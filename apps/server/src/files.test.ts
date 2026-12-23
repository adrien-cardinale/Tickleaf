import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { createApi } from "./app"
import { MAX_CHUNK_BYTES } from "./file-store"
import { openStore, type Store, type StoreOptions } from "./store"

const USER_A = "a".repeat(32)
const USER_B = "b".repeat(32)
const SECRET = "s".repeat(43)
const OTHER_SECRET = "t".repeat(43)
const FILE = "3f0c4c1e-0000-4000-8000-000000000001"
const OTHER_FILE = "3f0c4c1e-0000-4000-8000-000000000002"

let store: Store
let api: ReturnType<typeof createApi>

type Headers = Record<string, string>

function bearer(userId: string, secret = SECRET): Headers {
  return { Authorization: `Bearer ${userId}.${secret}` }
}

function postLog(data: string, headers = bearer(USER_A), snapshot = false) {
  return api.request("/api/log", {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ data, snapshot }),
  })
}

function put(path: string, body: Uint8Array<ArrayBuffer> | string, headers = bearer(USER_A)) {
  return api.request(`/api/files/${path}`, { method: "PUT", headers, body })
}

function get(path = "", headers = bearer(USER_A)) {
  return api.request(`/api/files${path}`, { headers })
}

function remove(id: string, headers = bearer(USER_A)) {
  return api.request(`/api/files/${id}`, { method: "DELETE", headers })
}

function chunk(length: number, value = 7): Uint8Array<ArrayBuffer> {
  return new Uint8Array(length).fill(value)
}

async function setup(options: StoreOptions = {}): Promise<void> {
  store = openStore(":memory:", options)
  api = createApi({ store })
  await postLog("QUJD")
}

async function reopen(options: StoreOptions): Promise<void> {
  store.close()
  await setup(options)
}

beforeEach(() => setup())
afterEach(() => store.close())

describe("envoi et lecture", () => {
  test("rend chaque morceau à l'identique et dit ce qui manque", async () => {
    expect((await put(`${FILE}/chunks/2?total=3`, chunk(10, 2))).status).toBe(204)
    expect((await put(`${FILE}/chunks/0?total=3`, chunk(20, 0))).status).toBe(204)
    expect(await (await get()).json()).toMatchObject({
      files: [{ id: FILE, chunks: 3, missing: [1] }],
      next: null,
      usedBytes: 34,
    })
    expect((await put(`${FILE}/chunks/1?total=3`, chunk(30, 1))).status).toBe(204)
    expect(await (await get()).json()).toMatchObject({ files: [{ id: FILE, missing: [] }] })

    const response = await get(`/${FILE}/chunks/2`)
    expect(response.headers.get("Content-Type")).toBe("application/octet-stream")
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(chunk(10, 2))
  })

  test("remplace un morceau renvoyé sans le compter deux fois", async () => {
    await put(`${FILE}/chunks/0?total=1`, chunk(100))
    await put(`${FILE}/chunks/0?total=1`, chunk(60, 9))
    expect(await (await get()).json()).toMatchObject({ usedBytes: 64 })
    expect(new Uint8Array(await (await get(`/${FILE}/chunks/0`)).arrayBuffer())).toEqual(chunk(60, 9))
  })

  test("liste page par page", async () => {
    await put(`${OTHER_FILE}/chunks/0?total=1`, chunk(1))
    await put(`${FILE}/chunks/0?total=1`, chunk(1))
    const first = (await (await get("?limit=1")).json()) as { files: { id: string }[]; next: string }
    expect(first).toMatchObject({ files: [{ id: FILE }], next: FILE })
    expect(await (await get(`?limit=1&after=${first.next}`)).json()).toMatchObject({
      files: [{ id: OTHER_FILE }],
      next: null,
    })
  })

  test("refuse un morceau, un total ou un identifiant invalide", async () => {
    const invalid = [
      `${FILE}/chunks/1?total=1`,
      `${FILE}/chunks/-1?total=1`,
      `${FILE}/chunks/0`,
      `${FILE}/chunks/0?total=5000`,
      "a%2F..%2Fb/chunks/0?total=1",
    ]
    for (const path of invalid) expect((await put(path, chunk(1))).status).toBe(400)
    expect((await put(`${FILE}/chunks/0?total=1`, "")).status).toBe(400)
    expect((await put(`${FILE}/chunks/0?total=1`, chunk(MAX_CHUNK_BYTES + 1))).status).toBe(400)
    expect((await put(`${FILE}/chunks/0?total=1`, chunk(10 * 1024 * 1024))).status).toBe(413)
    await put(`${FILE}/chunks/0?total=2`, chunk(1))
    expect((await put(`${FILE}/chunks/1?total=3`, chunk(1))).status).toBe(400)
    expect(await (await get()).json()).toMatchObject({ files: [{ id: FILE, chunks: 2 }] })
  })
})

describe("accès", () => {
  test("ne laisse aucun compte voir ou toucher les fichiers d'un autre", async () => {
    await postLog("QUJD", bearer(USER_B, OTHER_SECRET))
    await put(`${FILE}/chunks/0?total=1`, chunk(5))
    const other = bearer(USER_B, OTHER_SECRET)
    expect(await (await get("", other)).json()).toMatchObject({ files: [] })
    expect((await get(`/${FILE}/chunks/0`, other)).status).toBe(404)
    expect((await remove(FILE, other)).status).toBe(204)
    await put(`${FILE}/chunks/0?total=1`, chunk(3, 1), other)
    expect(new Uint8Array(await (await get(`/${FILE}/chunks/0`)).arrayBuffer())).toEqual(chunk(5))
  })

  test("refuse un mauvais secret partout", async () => {
    await put(`${FILE}/chunks/0?total=1`, chunk(5))
    for (const headers of [bearer(USER_A, OTHER_SECRET), {}]) {
      expect((await get("", headers)).status).toBe(401)
      expect((await get(`/${FILE}/chunks/0`, headers)).status).toBe(401)
      expect((await put(`${FILE}/chunks/0?total=1`, chunk(1), headers)).status).toBe(401)
      expect((await remove(FILE, headers)).status).toBe(401)
    }
  })

  test("n'ouvre pas de compte pour un fichier", async () => {
    const unknown = bearer(USER_B)
    expect((await put(`${FILE}/chunks/0?total=1`, chunk(1), unknown)).status).toBe(409)
    expect(store.check(USER_B, "x")).toBe("unknown")
    expect(await (await get("", unknown)).json()).toMatchObject({ files: [], usedBytes: 0 })
  })

  test("efface les fichiers avec le compte", async () => {
    await put(`${FILE}/chunks/0?total=1`, chunk(5))
    await api.request("/api/account", { method: "DELETE", headers: bearer(USER_A) })
    expect(store.files.readChunk(USER_A, FILE, 0)).toBeNull()
    expect((await get()).status).toBe(410)
    expect((await put(`${FILE}/chunks/0?total=1`, chunk(1))).status).toBe(410)
  })

  test("compte dans la limite de débit et autorise PUT depuis une autre origine", async () => {
    const origin = "https://app.example"
    const limited = createApi({ store, rateLimitPerMinute: 2, allowedOrigins: [origin] })
    const server = Bun.serve({ port: 0, fetch: limited.fetch })
    try {
      const url = `http://localhost:${server.port}/api/files`
      const preflight = await fetch(`${url}/${FILE}/chunks/0`, {
        method: "OPTIONS",
        headers: { Origin: origin, "Access-Control-Request-Method": "PUT" },
      })
      expect(preflight.headers.get("Access-Control-Allow-Methods")).toContain("PUT")
      expect((await fetch(url, { headers: bearer(USER_A) })).status).toBe(200)
      expect((await fetch(url, { headers: bearer(USER_A) })).status).toBe(200)
      expect((await fetch(url, { headers: bearer(USER_A) })).status).toBe(429)
    } finally {
      await server.stop(true)
    }
  })
})

describe("quotas", () => {
  test("partage le quota avec le journal et garde de la place aux tâches", async () => {
    await reopen({ maxUserBytes: 1000 })
    expect((await put(`${FILE}/chunks/0?total=2`, chunk(890))).status).toBe(204)
    expect((await put(`${FILE}/chunks/1?total=2`, chunk(10))).status).toBe(413)
    expect((await postLog("A".repeat(100))).status).toBe(201)
    expect((await postLog("A".repeat(100))).status).toBe(413)
  })

  test("rend la place d'un fichier supprimé", async () => {
    await reopen({ maxUserBytes: 1000 })
    await put(`${FILE}/chunks/0?total=1`, chunk(800))
    expect((await put(`${OTHER_FILE}/chunks/0?total=1`, chunk(800))).status).toBe(413)
    expect((await remove(FILE)).status).toBe(204)
    expect((await remove(FILE)).status).toBe(204)
    expect((await put(`${OTHER_FILE}/chunks/0?total=1`, chunk(800))).status).toBe(204)
    expect(await (await get()).json()).toMatchObject({ usedBytes: 804, maxBytes: 900 })
  })

  test("compte les fichiers dans la taille totale du relais", async () => {
    await reopen({ maxTotalBytes: 400_000 })
    expect((await put(`${FILE}/chunks/0?total=2`, chunk(200_000))).status).toBe(204)
    expect((await put(`${FILE}/chunks/1?total=2`, chunk(200_000))).status).toBe(413)
    expect((await postLog("QUJD")).status).toBe(201)
  })

  test("annonce au journal la place qui lui reste, pour que les appareils ne compactent pas à cause des fichiers", async () => {
    await reopen({ maxUserBytes: 1000 })
    await put(`${FILE}/chunks/0?total=1`, chunk(700))
    expect(store.status(USER_A)).toMatchObject({ usedBytes: 4, maxBytes: 300 })
  })
})
