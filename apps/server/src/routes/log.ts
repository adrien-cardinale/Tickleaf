import { type Context, Hono } from "hono"
import { z } from "zod"
import { type Credentials, parseCredentials, parseToken, SECRET_PATTERN, sha256Hex } from "../auth"
import { MAX_INVITATION_SECONDS } from "../invitation-store"
import type { LogWaiters } from "../log-waiters"
import type { LogPage, LogStatus, Store } from "../store"
import { INVALID_BODY, INVALID_QUERY, REFUSALS, UNAUTHORIZED } from "./refusals"

export const MAX_DATA_LENGTH = 8 * 1024 * 1024
const DEFAULT_LIMIT = 200
const MAX_LIMIT = 500
// Under the 60 seconds after which common reverse proxies drop a silent request.
export const MAX_WAIT_SECONDS = 50
const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/

const invitationSchema = z.object({
  owner: z.string().regex(SECRET_PATTERN),
  expiresIn: z.number().int().min(1).max(MAX_INVITATION_SECONDS),
  key: z.string().min(1).max(1000).regex(BASE64_PATTERN),
})
const bodySchema = z.object({
  data: z.string().min(1).max(MAX_DATA_LENGTH).regex(BASE64_PATTERN),
  snapshot: z.boolean().default(false),
  sponsor: z.string().max(100).optional(),
  invitation: invitationSchema.optional(),
})
const integer = (min: number) => z.coerce.number().int().min(min)
const querySchema = z.object({
  since: integer(0).default(0),
  limit: integer(1).default(DEFAULT_LIMIT),
  wait: z.coerce.number().min(0).optional(),
})
const compactSchema = z.object({ through: integer(1) })

export type LogRouteOptions = { store: Store; waiters: LogWaiters }

type LogQuery = z.output<typeof querySchema>
type LogAnswer = LogPage & LogStatus

function answerRefusal(c: Context, { status, ...answer }: (typeof REFUSALS)[keyof typeof REFUSALS]) {
  return c.json(answer, status)
}

export function createLogRoutes({ store, waiters }: LogRouteOptions) {
  function readLog({ userId }: Credentials, { since, limit }: LogQuery): LogAnswer {
    return { ...store.read(userId, since, Math.min(limit, MAX_LIMIT)), ...store.status(userId) }
  }

  function refuseReading({ userId, secretHash }: Credentials) {
    const access = store.check(userId, secretHash)
    if (access === "unauthorized") return REFUSALS.unauthorized
    return access === "deleted" || access === "expired" ? REFUSALS[access] : null
  }

  // An unknown account is never held: a stranger must not keep connections open for free.
  function holdUntilNews({ userId }: Credentials, answer: LogAnswer, seconds: number, signal: AbortSignal) {
    if (seconds === 0 || answer.logId === null || answer.entries.length > 0 || answer.lastSeq < answer.cursor)
      return null
    return waiters.wait(userId, seconds * 1000, signal)
  }

  return new Hono()
    .get("/", async (c) => {
      const credentials = await parseCredentials(c.req.header("Authorization"))
      if (!credentials) return c.json({ error: UNAUTHORIZED }, 401)
      const query = querySchema.safeParse(c.req.query())
      if (!query.success) return c.json({ error: INVALID_QUERY }, 400)
      const refusal = refuseReading(credentials)
      if (refusal) return answerRefusal(c, refusal)
      const answer = readLog(credentials, query.data)
      if (query.data.wait === undefined) return c.json(answer, 200)
      const seconds = Math.min(query.data.wait, MAX_WAIT_SECONDS)
      const holding = holdUntilNews(credentials, answer, seconds, c.req.raw.signal)
      if (!holding) return c.json({ ...answer, wait: answer.entries.length > 0 ? seconds : 0 }, 200)
      await holding
      const lateRefusal = refuseReading(credentials)
      if (lateRefusal) return answerRefusal(c, lateRefusal)
      return c.json({ ...readLog(credentials, query.data), wait: seconds }, 200)
    })
    .post("/", async (c) => {
      const credentials = await parseCredentials(c.req.header("Authorization"))
      if (!credentials) return c.json({ error: UNAUTHORIZED }, 401)
      const body = bodySchema.safeParse(await c.req.json().catch(() => null))
      if (!body.success) return c.json({ error: INVALID_BODY }, 400)
      const { data, snapshot } = body.data
      const sponsor = body.data.sponsor === undefined ? null : await parseToken(body.data.sponsor)
      const asked = body.data.invitation
      const invitation = asked && { ...asked, owner: await sha256Hex(asked.owner) }
      const options = { snapshot, sponsor, invitation }
      const result = store.append(credentials.userId, credentials.secretHash, data, options)
      if (result.kind !== "ok") return answerRefusal(c, REFUSALS[result.kind])
      waiters.wake(credentials.userId)
      const { seq, logId, expiresAt } = result
      // Without it, the app knows that this relay is too old for invitations.
      return c.json({ seq, logId, invitation: expiresAt && { expiresAt } }, 201)
    })
    .delete("/", async (c) => {
      const credentials = await parseCredentials(c.req.header("Authorization"))
      if (!credentials) return c.json({ error: UNAUTHORIZED }, 401)
      const access = store.check(credentials.userId, credentials.secretHash)
      if (access === "deleted" || access === "expired") return answerRefusal(c, REFUSALS[access])
      if (access !== "ok") return c.json({ error: UNAUTHORIZED }, 401)
      if (store.isInvitation(credentials.userId)) return answerRefusal(c, REFUSALS["written-once"])
      const query = compactSchema.safeParse(c.req.query())
      if (!query.success) return c.json({ error: INVALID_QUERY }, 400)
      const result = store.deleteThrough(credentials.userId, query.data.through)
      if (result.kind === "out-of-range") return c.json({ error: INVALID_QUERY }, 400)
      return c.body(null, 204)
    })
}
