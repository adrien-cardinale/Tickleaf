import { Hono } from "hono"
import { z } from "zod"
import { parseCredentials } from "../auth"
import type { LogWaiters } from "../log-waiters"
import type { Store } from "../store"
import { INVALID_BODY, REFUSALS, UNAUTHORIZED } from "./refusals"

const NOT_AN_INVITATION = "Ce lien n'est pas une invitation"

const readerSchema = z.object({ reader: z.string().regex(/^[0-9a-f]{32}$/) })

export function createInvitationRoutes({ store, waiters }: { store: Store; waiters: LogWaiters }) {
  return (
    new Hono()
      // Whoever takes the key is counted: its author can then tell whether someone has it without having joined.
      .post("/key", async (c) => {
        const credentials = await parseCredentials(c.req.header("Authorization"))
        if (!credentials) return c.json({ error: UNAUTHORIZED }, 401)
        const body = readerSchema.safeParse(await c.req.json().catch(() => null))
        if (!body.success) return c.json({ error: INVALID_BODY }, 400)
        const access = store.check(credentials.userId, credentials.secretHash)
        if (access !== "ok" && access !== "unknown") {
          const { status, ...answer } = REFUSALS[access]
          return c.json(answer, status)
        }
        const key = store.takeInvitationKey(credentials.userId, body.data.reader)
        return key === null ? c.json({ error: NOT_AN_INVITATION }, 404) : c.json({ key }, 200)
      })
      // The secret is that of its author, not the one of the link. Their clock may run ahead of this one: with
      // `expired`, whoever opens the link is told that its time was over.
      .delete("/", async (c) => {
        const credentials = await parseCredentials(c.req.header("Authorization"))
        if (!credentials) return c.json({ error: UNAUTHORIZED }, 401)
        const reason = c.req.query("expired") === "true" ? "expired" : "deleted"
        const result = store.withdrawInvitation(credentials.userId, credentials.secretHash, reason)
        if (result === "unauthorized") return c.json({ error: UNAUTHORIZED }, 401)
        if (result === "unknown") return c.json({ error: NOT_AN_INVITATION }, 404)
        waiters.wake(credentials.userId)
        return c.json({ readers: result.readers }, 200)
      })
  )
}
