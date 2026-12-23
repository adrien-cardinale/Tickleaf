import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { createApi } from "./app"
import { openStore, type Store } from "./store"

const LINK = "a".repeat(32)
const OTHER = "b".repeat(32)
const LINK_SECRET = "s".repeat(43)
const OWNER_SECRET = "o".repeat(43)
const DAY = 24 * 60 * 60
const READER = "1".repeat(32)

let now: number
let store: Store
let api: ReturnType<typeof createApi>

function open(options = {}): void {
  store = openStore(":memory:", { now: () => new Date(now), ...options })
  api = createApi({ store })
}

beforeEach(() => {
  now = Date.parse("2026-12-24T08:00:00.000Z")
  open()
})
afterEach(() => store.close())

type Call = { secret?: string; body?: unknown; id?: string }

async function call(method: string, path: string, { secret = LINK_SECRET, body, id = LINK }: Call = {}) {
  const response = await api.request(`/api${path}`, {
    method,
    headers: { Authorization: `Bearer ${id}.${secret}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await response.text()
  return { status: response.status, body: text === "" ? null : JSON.parse(text) }
}

const invitation = { owner: OWNER_SECRET, expiresIn: 7 * DAY, key: "Y2xl" }

function create(extra = {}) {
  return call("POST", "/log", { body: { data: "QUJD", invitation: { ...invitation, ...extra } } })
}

const takeKey = (reader = READER) => call("POST", "/invitation/key", { body: { reader } })
const withdraw = () => call("DELETE", "/invitation", { secret: OWNER_SECRET })

describe("invitation sur le relais", () => {
  test("se lit avec le lien, et donne la clé à part", async () => {
    const created = await create()
    expect(created).toMatchObject({ status: 201, body: { invitation: { expiresAt: "2026-12-31T08:00:00.000Z" } } })
    const page = await call("GET", "/log")
    expect(page.body.entries).toEqual([{ seq: 1, data: "QUJD" }])
    expect(JSON.stringify(page.body)).not.toContain("Y2xl")
    expect(await takeKey()).toEqual({ status: 200, body: { key: "Y2xl" } })
  })

  test("s’écrit une seule fois : le lien ne permet ni d’ajouter, ni de remplacer, ni d’effacer", async () => {
    await create()
    expect((await create()).status).toBe(409)
    expect((await call("POST", "/log", { body: { data: "QUJE" } })).status).toBe(409)
    expect((await call("DELETE", "/log?through=1")).status).toBe(409)
    expect((await call("DELETE", "/account")).status).toBe(409)
    expect((await call("PUT", "/files/fichier-1/chunks/0?total=1", { body: "x" })).status).toBe(409)
    expect((await call("DELETE", "/invitation")).status).toBe(401)
    expect((await call("GET", "/log")).body.entries).toHaveLength(1)
  })

  test("ne prend pas la place d’un journal qui existe", async () => {
    await call("POST", "/log", { body: { data: "QUJD" } })
    expect((await create()).status).toBe(409)
    expect((await takeKey()).status).toBe(404)
  })

  test("expire à l’heure du relais, qui efface alors son contenu", async () => {
    await create()
    now += 7 * DAY * 1000
    for (const answer of [await call("GET", "/log"), await takeKey()]) {
      expect(answer).toMatchObject({ status: 410, body: { reason: "expired" } })
    }
    expect(store.status(LINK).lastSeq).toBe(0)
    expect((await create()).status).toBe(410)
  })

  test("efface les invitations expirées même si personne n’ouvre plus leur lien", async () => {
    await create()
    now += 8 * DAY * 1000
    await call("POST", "/log", { id: OTHER, body: { data: "QUJD", invitation } })
    expect(store.status(LINK).lastSeq).toBe(0)
    expect(store.status(OTHER).lastSeq).toBe(1)
  })

  test("refuse une durée trop longue ou absurde", async () => {
    for (const expiresIn of [0, -1, 91 * DAY, 1.5, "7"]) expect((await create({ expiresIn })).status).toBe(400)
  })

  test("son auteur la retire, et apprend qui a pris la clé, autant de fois qu’il le demande", async () => {
    await create()
    await call("GET", "/log")
    expect((await takeKey("court")).status).toBe(400)
    for (const reader of [READER, READER, "2".repeat(32)]) await takeKey(reader)
    const readers = [READER, "2".repeat(32)]
    expect(await withdraw()).toEqual({ status: 200, body: { readers } })
    expect(await withdraw()).toEqual({ status: 200, body: { readers } })
    for (const answer of [await call("GET", "/log"), await takeKey()]) {
      expect(answer).toMatchObject({ status: 410, body: { reason: "deleted" } })
    }
  })

  test("garde aussi qui a pris la clé d’une invitation expirée", async () => {
    await create()
    await takeKey()
    now += 8 * DAY * 1000
    expect((await withdraw()).body).toEqual({ readers: [READER] })
  })

  test("retirée après sa date, elle reste une invitation expirée", async () => {
    await create()
    now += 8 * DAY * 1000
    expect((await withdraw()).status).toBe(200)
    expect(await call("GET", "/log")).toMatchObject({ status: 410, body: { reason: "expired" } })
    expect((await withdraw()).status).toBe(200)
    expect(await takeKey()).toMatchObject({ status: 410, body: { reason: "expired" } })
  })

  test("son auteur peut dire qu’elle a expiré, mais pas pour une invitation déjà retirée", async () => {
    await create()
    expect((await call("DELETE", "/invitation?expired=true", { secret: OWNER_SECRET })).status).toBe(200)
    expect(await call("GET", "/log")).toMatchObject({ status: 410, body: { reason: "expired" } })
    await call("POST", "/log", { id: OTHER, body: { data: "QUJD", invitation } })
    const again = { secret: OWNER_SECRET, id: OTHER }
    await call("DELETE", "/invitation", again)
    await call("DELETE", "/invitation?expired=true", again)
    expect(await call("GET", "/log", { id: OTHER })).toMatchObject({ status: 410, body: { reason: "deleted" } })
  })

  test("ne retient pas plus de lecteurs qu’il n’en faut, sans oublier qu’il y en a eu d’autres", async () => {
    await create()
    for (let index = 0; index < 250; index += 1) await takeKey(index.toString(16).padStart(32, "0"))
    const { readers } = (await withdraw()).body
    expect(readers.length).toBeLessThan(250)
    expect(readers).toContain("")
  })

  test("ne parraine aucun journal quand les inscriptions sont fermées", async () => {
    await create()
    const sponsored = await api.request("/api/log", {
      method: "POST",
      headers: { Authorization: `Bearer ${OTHER}.${LINK_SECRET}` },
      body: JSON.stringify({ data: "QUJD", sponsor: `${LINK}.${LINK_SECRET}` }),
    })
    expect(sponsored.status).toBe(201)
    expect(store.canSponsor(LINK)).toBe(false)
  })
})
