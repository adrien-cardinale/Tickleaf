import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { createApi } from "./app"
import { DEFAULT_MAX_USER_BYTES, openStore, type Store, type StoreOptions } from "./store"

const USER_A = "a".repeat(32)
const USER_B = "b".repeat(32)
const SECRET = "s".repeat(43)
const OTHER_SECRET = "t".repeat(43)

let store: Store
let api: ReturnType<typeof createApi>

function bearer(userId: string, secret = SECRET): Record<string, string> {
  return { Authorization: `Bearer ${userId}.${secret}` }
}

function post(data: unknown, headers: Record<string, string> = bearer(USER_A)) {
  return api.request("/api/log", {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ data }),
  })
}

function postSnapshot(data: string, headers: Record<string, string> = bearer(USER_A)) {
  return api.request("/api/log", {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ data, snapshot: true }),
  })
}

function compact(query: string, headers: Record<string, string> = bearer(USER_A)) {
  return api.request(`/api/log${query}`, { method: "DELETE", headers })
}

function deleteAccount(headers: Record<string, string> = bearer(USER_A)) {
  return api.request("/api/account", { method: "DELETE", headers })
}

function get(query = "", headers: Record<string, string> = bearer(USER_A)) {
  return api.request(`/api/log${query}`, { headers })
}

function setup(options: StoreOptions = {}): void {
  store = openStore(":memory:", options)
  api = createApi({ store })
}

function reopen(options: StoreOptions): void {
  store.close()
  setup(options)
}

beforeEach(() => setup())
afterEach(() => store.close())

describe("health", () => {
  test("répond sans authentification", async () => {
    const response = await api.request("/api/health")
    expect(await response.json()).toEqual({ status: "ok" })
  })
})

describe("POST /api/log", () => {
  test("inscrit implicitement puis numérote 1, 2, 3", async () => {
    for (const expected of [1, 2, 3]) {
      const response = await post("QUJD")
      expect(response.status).toBe(201)
      expect(await response.json()).toEqual({ seq: expected, logId: expect.any(String) })
    }
  })

  test("numérote séparément chaque utilisateur", async () => {
    await post("QUJD")
    await post("QUJD")
    const response = await post("QUJD", bearer(USER_B, OTHER_SECRET))
    expect(await response.json()).toMatchObject({ seq: 1 })
  })

  test("refuse un mauvais secret pour un utilisateur connu", async () => {
    await post("QUJD")
    const response = await post("QUJD", bearer(USER_A, OTHER_SECRET))
    expect(response.status).toBe(401)
  })

  test("refuse une authentification mal formée", async () => {
    const malformed: Record<string, string>[] = [
      {},
      { Authorization: "Basic abc" },
      { Authorization: `Bearer ${USER_A}` },
      { Authorization: `Bearer ${"A".repeat(32)}.${SECRET}` },
      { Authorization: `Bearer ${USER_A}.court` },
      { Authorization: `Bearer ${USER_A}.${SECRET}.extra` },
    ]
    for (const headers of malformed) expect((await post("QUJD", headers)).status).toBe(401)
  })

  test("refuse des données invalides", async () => {
    for (const data of ["", "pas du base64!", 12, null, "A".repeat(8 * 1024 * 1024 + 1)]) {
      const response = await post(data)
      expect(response.status).toBe(400)
      expect(await response.json()).toHaveProperty("error")
    }
    const noBody = await api.request("/api/log", { method: "POST", headers: bearer(USER_A), body: "nope" })
    expect(noBody.status).toBe(400)
  })

  test("ne crée pas d'utilisateur quand les données sont invalides", async () => {
    await post("")
    expect(store.check(USER_A, "x")).toBe("unknown")
  })

  test("refuse l'inscription quand elle est fermée mais accepte les utilisateurs existants", async () => {
    reopen({ allowSignup: false })
    const response = await post("QUJD")
    expect(response.status).toBe(403)
    expect(await response.json()).toHaveProperty("error")
    expect((await get()).status).toBe(200)
  })

  test("accepte les utilisateurs existants quand l'inscription est fermée ensuite", async () => {
    const path = `${import.meta.dir}/../.tmp-relay-${crypto.randomUUID()}.db`
    const open = openStore(path)
    try {
      const { parseCredentials } = await import("./auth")
      const credentials = await parseCredentials(`Bearer ${USER_A}.${SECRET}`)
      if (!credentials) throw new Error("identifiants invalides")
      open.append(USER_A, credentials.secretHash, "QUJD")
      open.close()
      const reopened = openStore(path, { allowSignup: false })
      expect(reopened.append(USER_A, credentials.secretHash, "QUJD")).toMatchObject({ kind: "ok", seq: 2 })
      reopened.close()
    } finally {
      for (const suffix of ["", "-wal", "-shm"])
        await Bun.file(`${path}${suffix}`)
          .delete()
          .catch(() => undefined)
    }
  })
})

describe("GET /api/log", () => {
  test("renvoie les entrées après since, dans l'ordre", async () => {
    await post("QUJD")
    await post("REVG")
    await post("R0hJ")
    const body = await (await get("?since=1")).json()
    expect(body).toEqual({
      entries: [
        { seq: 2, data: "REVG" },
        { seq: 3, data: "R0hJ" },
      ],
      cursor: 3,
      hasMore: false,
      logId: expect.any(String),
      lastSeq: 3,
      usedBytes: 12,
      maxBytes: DEFAULT_MAX_USER_BYTES,
    })
  })

  test("pagine avec limit et hasMore", async () => {
    for (let index = 0; index < 5; index += 1) await post("QUJD")
    const first = await (await get("?since=0&limit=2")).json()
    expect(first.entries.map((entry: { seq: number }) => entry.seq)).toEqual([1, 2])
    expect(first).toMatchObject({ cursor: 2, hasMore: true })
    const last = await (await get("?since=4&limit=2")).json()
    expect(last).toMatchObject({ cursor: 5, hasMore: false })
  })

  test("plafonne limit à 500 et refuse les paramètres invalides", async () => {
    expect((await get("?limit=100000")).status).toBe(200)
    expect((await get("?since=-1")).status).toBe(400)
    expect((await get("?limit=0")).status).toBe(400)
    expect((await get("?since=abc")).status).toBe(400)
  })

  test("utilisateur inconnu : liste vide sans création", async () => {
    const response = await get("?since=7")
    expect(await response.json()).toEqual({
      entries: [],
      cursor: 7,
      hasMore: false,
      logId: null,
      lastSeq: 0,
      usedBytes: 0,
      maxBytes: DEFAULT_MAX_USER_BYTES,
    })
    expect(store.check(USER_A, "x")).toBe("unknown")
  })

  test("mauvais secret ou format invalide : 401", async () => {
    await post("QUJD")
    expect((await get("", bearer(USER_A, OTHER_SECRET))).status).toBe(401)
    expect((await get("", {})).status).toBe(401)
  })

  test("isole les utilisateurs", async () => {
    await post("QUJD")
    await post("REVG", bearer(USER_B, OTHER_SECRET))
    const body = await (await get("", bearer(USER_B, OTHER_SECRET))).json()
    expect(body.entries).toEqual([{ seq: 1, data: "REVG" }])
  })

  test("plafonne la taille d'une page en gardant au moins une entrée", async () => {
    const big = "A".repeat(5 * 1024 * 1024)
    await post(big)
    await post(big)
    const first = await (await get()).json()
    expect(first.entries).toHaveLength(1)
    expect(first).toMatchObject({ cursor: 1, hasMore: true })
    const second = await (await get("?since=1")).json()
    expect(second).toMatchObject({ cursor: 2, hasMore: false })
  })
})

describe("DELETE /api/account", () => {
  test("supprime l'utilisateur et son journal", async () => {
    await post("QUJD")
    await post("QUJD", bearer(USER_B, OTHER_SECRET))
    const response = await api.request("/api/account", { method: "DELETE", headers: bearer(USER_A) })
    expect(response.status).toBe(204)
    expect((await get("", bearer(USER_B, OTHER_SECRET))).status).toBe(200)
    expect(store.read(USER_B, 0, 10).entries).toHaveLength(1)
    expect(store.read(USER_A, 0, 10).entries).toHaveLength(0)
  })

  test("répond 410 aux identifiants d'un compte supprimé", async () => {
    await post("QUJD")
    await deleteAccount()
    for (const response of [await get(), await post("QUJD"), await postSnapshot("QUJD"), await compact("?through=1")]) {
      expect(response.status).toBe(410)
      expect(await response.json()).toHaveProperty("error")
    }
    expect((await get("", bearer(USER_A, OTHER_SECRET))).status).toBe(401)
    expect((await post("QUJD", bearer(USER_A, OTHER_SECRET))).status).toBe(401)
  })

  test("accepte de répéter la suppression", async () => {
    await post("QUJD")
    expect((await deleteAccount()).status).toBe(204)
    expect((await deleteAccount()).status).toBe(204)
    expect((await deleteAccount(bearer(USER_A, OTHER_SECRET))).status).toBe(401)
  })

  test("refuse sans identifiants valides", async () => {
    await post("QUJD")
    const wrong = await api.request("/api/account", { method: "DELETE", headers: bearer(USER_A, OTHER_SECRET) })
    expect(wrong.status).toBe(401)
    const unknown = await api.request("/api/account", { method: "DELETE", headers: bearer(USER_B) })
    expect(unknown.status).toBe(401)
    expect(store.read(USER_A, 0, 10).entries).toHaveLength(1)
  })
})

describe("identifiant du journal", () => {
  test("reste le même pour un compte et diffère entre comptes", async () => {
    const first = await (await post("QUJD")).json()
    const second = await (await post("QUJD")).json()
    const other = await (await post("QUJD", bearer(USER_B, OTHER_SECRET))).json()
    expect(second.logId).toBe(first.logId)
    expect((await (await get()).json()).logId).toBe(first.logId)
    expect(other.logId).not.toBe(first.logId)
  })
})

describe("DELETE /api/log", () => {
  test("supprime le début du journal sans changer la numérotation", async () => {
    for (let index = 0; index < 3; index += 1) await post("QUJD")
    expect((await compact("?through=2")).status).toBe(204)
    expect(await (await get("?since=0")).json()).toMatchObject({
      entries: [{ seq: 3, data: "QUJD" }],
      cursor: 3,
      hasMore: false,
      lastSeq: 3,
      usedBytes: 4,
    })
    expect(await (await post("QUJD")).json()).toMatchObject({ seq: 4 })
  })

  test("garde toujours la dernière entrée", async () => {
    await post("QUJD")
    await post("QUJD")
    expect((await compact("?through=2")).status).toBe(400)
    expect((await compact("?through=9")).status).toBe(400)
    expect(store.read(USER_A, 0, 10).entries).toHaveLength(2)
  })

  test("refuse les paramètres invalides", async () => {
    await post("QUJD")
    await post("QUJD")
    for (const query of ["", "?through=", "?through=0", "?through=-1", "?through=1.5", "?through=abc"])
      expect((await compact(query)).status).toBe(400)
  })

  test("refuse sans identifiants valides", async () => {
    await post("QUJD")
    await post("QUJD")
    expect((await compact("?through=1", {})).status).toBe(401)
    expect((await compact("?through=1", bearer(USER_A, OTHER_SECRET))).status).toBe(401)
    expect((await compact("?through=1", bearer(USER_B))).status).toBe(401)
  })

  test("ne touche pas aux autres comptes", async () => {
    for (const headers of [bearer(USER_A), bearer(USER_B, OTHER_SECRET)]) {
      await post("QUJD", headers)
      await post("QUJD", headers)
    }
    await compact("?through=1")
    expect(store.read(USER_B, 0, 10).entries).toHaveLength(2)
    expect(store.status(USER_B).usedBytes).toBe(8)
  })
})

describe("quota de stockage", () => {
  test("refuse l'écriture au-delà du quota par utilisateur", async () => {
    reopen({ maxUserBytes: 10 })
    expect((await post("QUJD")).status).toBe(201)
    expect((await post("QUJD")).status).toBe(201)
    const refused = await post("QUJD")
    expect(refused.status).toBe(413)
    expect(await refused.json()).toHaveProperty("error")
    expect((await get()).json()).resolves.toMatchObject({ cursor: 2 })
  })

  test("le quota est compté par utilisateur", async () => {
    reopen({ maxUserBytes: 6 })
    expect((await post("QUJD")).status).toBe(201)
    expect((await post("QUJD")).status).toBe(413)
    expect((await post("QUJD", bearer(USER_B, OTHER_SECRET))).status).toBe(201)
  })
})

describe("compactage d'un compte plein", () => {
  test("un instantané dispose du double du quota, puis la suppression libère la place", async () => {
    reopen({ maxUserBytes: 8 })
    await post("QUJD")
    await post("QUJD")
    expect((await post("QUJD")).status).toBe(413)
    expect((await postSnapshot("QUJD")).status).toBe(201)
    expect((await postSnapshot("QUJD")).status).toBe(201)
    expect((await postSnapshot("QUJD")).status).toBe(413)
    expect((await compact("?through=3")).status).toBe(204)
    expect(store.status(USER_A).usedBytes).toBe(4)
    expect((await post("QUJD")).status).toBe(201)
  })

  test("refuse un champ snapshot qui n'est pas un booléen", async () => {
    const response = await api.request("/api/log", {
      method: "POST",
      headers: bearer(USER_A),
      body: JSON.stringify({ data: "QUJD", snapshot: "oui" }),
    })
    expect(response.status).toBe(400)
  })
})

describe("espace total du relais", () => {
  const TOTAL_BYTES = 100_000
  const LARGE_DATA = "A".repeat(40_000)

  test("refuse l'écriture sans créer de compte quand le relais est plein", async () => {
    reopen({ maxTotalBytes: TOTAL_BYTES })
    expect((await post(LARGE_DATA)).status).toBe(201)
    const refused = await post(LARGE_DATA, bearer(USER_B, OTHER_SECRET))
    expect(refused.status).toBe(413)
    expect(await refused.json()).toHaveProperty("error")
    expect(store.check(USER_B, "x")).toBe("unknown")
  })

  test("laisse un compte existant se compacter, dans une limite fixe", async () => {
    reopen({ maxTotalBytes: TOTAL_BYTES })
    await post(LARGE_DATA)
    expect((await post(LARGE_DATA)).status).toBe(413)
    expect((await postSnapshot(LARGE_DATA, bearer(USER_B, OTHER_SECRET))).status).toBe(413)
    expect((await postSnapshot(LARGE_DATA)).status).toBe(201)
    expect((await compact("?through=1")).status).toBe(204)
    expect((await post("QUJD")).status).toBe(201)
    const statuses: number[] = []
    for (let index = 0; index < 5; index += 1) statuses.push((await postSnapshot(LARGE_DATA)).status)
    expect(statuses.at(-1)).toBe(413)
  })

  test("0 désactive la limite", async () => {
    reopen({ maxTotalBytes: 0 })
    for (let index = 0; index < 4; index += 1) expect((await post(LARGE_DATA)).status).toBe(201)
  })
})

describe("limitation de débit", () => {
  const ORIGIN = "https://example.github.io"

  function getFrom(address: string, headers: Record<string, string> = bearer(USER_A)) {
    return api.request("/api/log", { headers }, { requestIP: () => ({ address, family: "IPv4", port: 1 }) })
  }

  test("limite par adresse, même si les identifiants changent", async () => {
    api = createApi({ store, rateLimitPerMinute: 2 })
    expect((await getFrom("192.0.2.1")).status).toBe(200)
    expect((await getFrom("192.0.2.1", bearer(USER_B))).status).toBe(200)
    const limited = await getFrom("192.0.2.1", bearer("c".repeat(32)))
    expect(limited.status).toBe(429)
    expect(await limited.json()).toHaveProperty("error")
    expect((await getFrom("192.0.2.2")).status).toBe(200)
  })

  test("ignore X-Forwarded-For par défaut", async () => {
    api = createApi({ store, rateLimitPerMinute: 1 })
    await getFrom("192.0.2.1", { ...bearer(USER_A), "X-Forwarded-For": "198.51.100.1" })
    const limited = await getFrom("192.0.2.1", { ...bearer(USER_A), "X-Forwarded-For": "198.51.100.2" })
    expect(limited.status).toBe(429)
  })

  test("derrière un proxy de confiance, utilise la dernière entrée de X-Forwarded-For", async () => {
    api = createApi({ store, rateLimitPerMinute: 1, trustProxy: true })
    const forwarded = (value: string) => getFrom("192.0.2.1", { ...bearer(USER_A), "X-Forwarded-For": value })
    expect((await forwarded("203.0.113.1, 198.51.100.1")).status).toBe(200)
    expect((await forwarded("203.0.113.2, 198.51.100.1")).status).toBe(429)
    expect((await forwarded("203.0.113.1, 198.51.100.2")).status).toBe(200)
  })

  test("garde les en-têtes CORS sur une réponse 429", async () => {
    api = createApi({ store, rateLimitPerMinute: 1, allowedOrigins: [ORIGIN] })
    const headers = { ...bearer(USER_A), Origin: ORIGIN }
    await getFrom("192.0.2.1", headers)
    const limited = await getFrom("192.0.2.1", headers)
    expect(limited.status).toBe(429)
    expect(limited.headers.get("Access-Control-Allow-Origin")).toBe(ORIGIN)
  })
})

describe("CORS", () => {
  const ALLOWED_ORIGIN = "https://example.github.io"

  function preflight(origin: string) {
    return api.request("/api/log", {
      method: "OPTIONS",
      headers: {
        Origin: origin,
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "Authorization, Content-Type",
      },
    })
  }

  test("autorise une origine listée", async () => {
    api = createApi({ store, allowedOrigins: [ALLOWED_ORIGIN] })
    const response = await preflight(ALLOWED_ORIGIN)
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe(ALLOWED_ORIGIN)
    expect(response.headers.get("Access-Control-Allow-Headers")).toBe("Authorization,Content-Type")
  })

  test("autorise la méthode DELETE pour la suppression du compte", async () => {
    api = createApi({ store, allowedOrigins: [ALLOWED_ORIGIN] })
    const response = await preflight(ALLOWED_ORIGIN)
    expect(response.headers.get("Access-Control-Allow-Methods")).toContain("DELETE")
  })

  test("ignore une origine non listée", async () => {
    api = createApi({ store, allowedOrigins: [ALLOWED_ORIGIN] })
    const response = await preflight("https://autre.example")
    expect(response.headers.get("Access-Control-Allow-Origin")).toBeNull()
  })

  test("n'envoie aucun en-tête CORS sans origine configurée", async () => {
    const response = await preflight(ALLOWED_ORIGIN)
    expect(response.headers.get("Access-Control-Allow-Origin")).toBeNull()
  })
})

describe("routes inconnues", () => {
  test("renvoient une erreur JSON", async () => {
    const response = await api.request("/api/tasks")
    expect(response.status).toBe(404)
    expect(await response.json()).toHaveProperty("error")
  })
})
