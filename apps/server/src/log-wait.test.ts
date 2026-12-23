import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { createApi } from "./app"
import { createLogWaiters, type LogWaiters, type LogWaitersOptions } from "./log-waiters"
import { openStore, type Store } from "./store"

const USER_A = "a".repeat(32)
const USER_B = "b".repeat(32)
const SECRET = "s".repeat(43)

let store: Store
let waiters: LogWaiters
let api: ReturnType<typeof createApi>

function setup(options: LogWaitersOptions = {}): void {
  store = openStore(":memory:")
  waiters = createLogWaiters(options)
  api = createApi({ store, waiters })
}

beforeEach(() => setup())
afterEach(() => {
  waiters.close()
  store.close()
})

function headers(userId: string) {
  return { Authorization: `Bearer ${userId}.${SECRET}` }
}

function post(userId = USER_A) {
  return api.request("/api/log", { method: "POST", headers: headers(userId), body: JSON.stringify({ data: "QUJD" }) })
}

async function get(query: string, userId = USER_A, signal?: AbortSignal) {
  const response = await api.request(`/api/log${query}`, { headers: headers(userId), signal })
  return { status: response.status, body: await response.json() }
}

async function untilHeld(count: number): Promise<void> {
  while (waiters.count() !== count) await Bun.sleep(1)
}

describe("GET /api/log?wait", () => {
  test("se réveille dès qu'une entrée arrive", async () => {
    await post()
    const startedAt = performance.now()
    const waiting = get("?since=1&wait=20")
    await untilHeld(1)
    await post()
    expect((await waiting).body).toMatchObject({ entries: [{ seq: 2 }], cursor: 2, lastSeq: 2, wait: 20 })
    expect(performance.now() - startedAt).toBeLessThan(1000)
    expect(waiters.count()).toBe(0)
  })

  test("répond tout de suite quand il y a déjà du nouveau ou que le journal est plus court que le curseur", async () => {
    await post()
    expect((await get("?since=0&wait=20")).body).toMatchObject({ entries: [{ seq: 1 }], wait: 20 })
    expect((await get("?since=9&wait=20")).body).toMatchObject({ entries: [], lastSeq: 1 })
  })

  test("répond une page vide au bout du délai", async () => {
    await post()
    expect((await get("?since=1&wait=0.05")).body).toMatchObject({ entries: [], cursor: 1, wait: 0.05 })
    expect(waiters.count()).toBe(0)
  })

  test("ne réveille pas les autres journaux", async () => {
    await post(USER_A)
    await post(USER_B)
    const waiting = get("?since=1&wait=0.1", USER_B)
    await untilHeld(1)
    await post(USER_A)
    expect(waiters.count()).toBe(1)
    expect((await waiting).body).toMatchObject({ entries: [] })
  })

  test("ne retient ni un inconnu ni une requête sans wait, et plafonne la durée", async () => {
    expect((await get("?wait=20", USER_B)).body).toMatchObject({ logId: null, wait: 0 })
    await post()
    expect((await get("?since=1")).body).not.toHaveProperty("wait")
    expect((await get("?wait=-1")).status).toBe(400)
    expect((await get("?since=0&wait=100000")).body.wait).toBe(50)
  })

  test("prévient ceux qui attendent un compte supprimé", async () => {
    await post()
    const waiting = get("?since=1&wait=20")
    await untilHeld(1)
    await api.request("/api/account", { method: "DELETE", headers: headers(USER_A) })
    expect((await waiting).status).toBe(410)
  })

  test("borne le nombre de requêtes retenues par journal", async () => {
    setup({ maxWaitersPerLog: 1 })
    await post()
    const waiting = get("?since=1&wait=20")
    await untilHeld(1)
    expect((await get("?since=1&wait=20")).body).toMatchObject({ entries: [], wait: 0 })
    waiters.close()
    expect((await waiting).status).toBe(200)
    expect((await get("?since=1&wait=20")).body).toMatchObject({ wait: 0 })
  })

  test("oublie un client qui s'en va, sur un vrai serveur", async () => {
    await post()
    const server = Bun.serve({ port: 0, fetch: api.fetch })
    const controller = new AbortController()
    const url = `http://localhost:${server.port}/api/log?since=1&wait=20`
    const waiting = fetch(url, { headers: headers(USER_A), signal: controller.signal }).catch(() => null)
    await untilHeld(1)
    controller.abort()
    await waiting
    await untilHeld(0)
    await server.stop(true)
  })

  test("réveille des milliers de clients en peu de temps", async () => {
    setup({ maxWaitersPerLog: 5000 })
    await post()
    const waiting = Array.from({ length: 3000 }, () => get("?since=1&wait=20"))
    await untilHeld(3000)
    const startedAt = performance.now()
    await post()
    const answers = await Promise.all(waiting)
    expect(answers.every(({ body }) => body.cursor === 2)).toBe(true)
    expect(performance.now() - startedAt).toBeLessThan(2000)
  })
})
