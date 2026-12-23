import { expect, test } from "bun:test"
import { createGraphClient, type GraphClientOptions, GraphRefusal, retryAfterMs } from "./graph-client"

const URL_BASE = "https://graph.fake/v1.0"

function clientOf(answer: (url: string, count: number) => Response, options: Partial<GraphClientOptions> = {}) {
  const calls: { url: string; token: string | null }[] = []
  const waits: number[] = []
  const client = createGraphClient({
    graphUrl: URL_BASE,
    fetch: async (url, init) => {
      calls.push({ url, token: new Headers(init.headers).get("Authorization") })
      return answer(url, calls.length)
    },
    getAccessToken: async () => "jeton",
    sleep: async (ms) => void waits.push(ms),
    ...options,
  })
  return { client, calls, waits }
}

test("attend le temps demandé par Microsoft", async () => {
  const { client, waits } = clientOf((_, count) =>
    count === 1 ? new Response("", { status: 429, headers: { "Retry-After": "7" } }) : Response.json({ ok: 1 }),
  )
  expect(await client.getJson("/me")).toEqual({ ok: 1 })
  expect(waits[0]).toBe(7000)
})

test("lit Retry-After en secondes ou en date", () => {
  const now = Date.parse("2026-01-01T00:00:00Z")
  expect(retryAfterMs("12", now)).toBe(12_000)
  expect(retryAfterMs("Thu, 01 Jan 2026 00:00:30 GMT", now)).toBe(30_000)
  expect(retryAfterMs("bientôt", now)).toBeNull()
})

test("ne renouvelle qu'une fois un jeton expiré pour plusieurs requêtes", async () => {
  const forced: boolean[] = []
  const { client, calls } = clientOf(
    () => (calls.at(-1)?.token === "Bearer neuf" ? Response.json({}) : new Response("", { status: 401 })),
    {
      getAccessToken: async (options) => {
        forced.push(options?.forceRefresh ?? false)
        return options?.forceRefresh ? "neuf" : "vieux"
      },
    },
  )
  await Promise.all(["/a", "/b", "/c", "/d"].map((path) => client.getJson(path)))
  expect(forced).toEqual([false, true])
})

test("rend un refus définitif sans insister", async () => {
  const { client, calls } = clientOf(() => new Response("", { status: 404 }))
  await expect(client.getJson("/x")).rejects.toBeInstanceOf(GraphRefusal)
  expect(calls).toHaveLength(1)
})

test("finit par abandonner un serveur en panne ou injoignable", async () => {
  const broken = clientOf(() => new Response("", { status: 500 }))
  await expect(broken.client.getJson("/x")).rejects.toMatchObject({ status: 500 })
  const offline = clientOf(() => {
    throw new TypeError("Failed to fetch")
  })
  await expect(offline.client.getJson("/x")).rejects.toMatchObject({ kind: "network" })
})

test("reprend dans un lot les seules réponses refusées", async () => {
  const sizes: number[] = []
  const client = createGraphClient({
    graphUrl: URL_BASE,
    getAccessToken: async () => "jeton",
    sleep: async () => {},
    fetch: async (address, init) => {
      if (!address.endsWith("/$batch")) {
        sizes.push(1)
        return Response.json({ url: address.slice(URL_BASE.length) })
      }
      const { requests } = JSON.parse(String(init.body)) as { requests: { id: string; url: string }[] }
      sizes.push(requests.length)
      const isFirst = sizes.length === 1
      const responses = requests.map(({ id, url }) =>
        isFirst && url === "/3"
          ? { id, status: 429, headers: { "Retry-After": "1" }, body: {} }
          : { id, status: url === "/5" ? 404 : 200, body: { url } },
      )
      return Response.json({ responses: responses.reverse() })
    },
  })
  const answers = await client.getMany(Array.from({ length: 25 }, (_, index) => `/${index}`))
  expect(answers[3]).toEqual({ url: "/3" })
  expect(answers[5]).toBeInstanceOf(GraphRefusal)
  expect(answers[24]).toEqual({ url: "/24" })
  expect(sizes.reduce((sum, size) => sum + size, 0)).toBe(26)
})
