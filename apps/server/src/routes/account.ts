import { Hono } from "hono"
import { parseCredentials } from "../auth"
import type { LogWaiters } from "../log-waiters"
import type { Store } from "../store"
import { REFUSALS, UNAUTHORIZED } from "./refusals"

export function createAccountRoutes({ store, waiters }: { store: Store; waiters: LogWaiters }) {
  return new Hono().delete("/", async (c) => {
    const credentials = await parseCredentials(c.req.header("Authorization"))
    if (!credentials) return c.json({ error: UNAUTHORIZED }, 401)
    const access = store.check(credentials.userId, credentials.secretHash)
    if (access === "unauthorized" || access === "unknown") return c.json({ error: UNAUTHORIZED }, 401)
    if (access === "ok" && store.isInvitation(credentials.userId)) {
      const { status, error } = REFUSALS["written-once"]
      return c.json({ error }, status)
    }
    if (access === "ok") store.deleteUser(credentials.userId)
    waiters.wake(credentials.userId)
    return c.body(null, 204)
  })
}
