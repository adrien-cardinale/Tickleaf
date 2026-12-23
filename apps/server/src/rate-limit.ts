import type { MiddlewareHandler } from "hono"
import { clientKeyOf } from "./client-address"

const WINDOW_MS = 60_000
const MAX_TRACKED_CLIENTS = 10_000

type Window = { startedAt: number; count: number }

export type RateLimitOptions = { limit: number; trustProxy: boolean }

export function createRequestCounter(maxTrackedClients = MAX_TRACKED_CLIENTS) {
  const windows = new Map<string, Window>()

  function makeRoom(): void {
    const oldest = windows.keys().next()
    if (windows.size >= maxTrackedClients && !oldest.done) windows.delete(oldest.value)
  }

  return {
    trackedClients: () => windows.size,
    count(key: string, now: number): number {
      const window = windows.get(key)
      if (window && now - window.startedAt < WINDOW_MS) {
        window.count += 1
        return window.count
      }
      windows.delete(key)
      makeRoom()
      windows.set(key, { startedAt: now, count: 1 })
      return 1
    },
  }
}

export function rateLimit({ limit, trustProxy }: RateLimitOptions): MiddlewareHandler {
  const counter = createRequestCounter()
  return async (c, next) => {
    if (limit <= 0) return next()
    if (counter.count(clientKeyOf(c, trustProxy), Date.now()) > limit)
      return c.json({ error: "Trop de requêtes, réessayez dans une minute" }, 429)
    return next()
  }
}
