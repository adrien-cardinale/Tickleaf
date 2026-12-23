import { Hono } from "hono"
import { z } from "zod"
import { parseCredentials } from "../auth"
import type { Store, WriteRefusal } from "../store"

export const MAX_DATA_LENGTH = 8 * 1024 * 1024
const DEFAULT_LIMIT = 200
const MAX_LIMIT = 500
const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/

export const UNAUTHORIZED = "Identifiants invalides"
export const SIGNUP_CLOSED = "Les inscriptions sont fermées sur ce serveur"
export const QUOTA_EXCEEDED = "Quota de stockage atteint sur ce serveur"
export const SERVER_FULL = "Espace de stockage du serveur épuisé"
export const ACCOUNT_DELETED = "Ce compte a été supprimé du serveur"
export const INVALID_BODY = "Corps de requête invalide"
const INVALID_QUERY = "Paramètres de requête invalides"

const REFUSALS = {
  unauthorized: { status: 401, error: UNAUTHORIZED },
  "account-deleted": { status: 410, error: ACCOUNT_DELETED },
  "signup-closed": { status: 403, error: SIGNUP_CLOSED },
  "quota-exceeded": { status: 413, error: QUOTA_EXCEEDED },
  "server-full": { status: 413, error: SERVER_FULL },
} as const satisfies Record<WriteRefusal["kind"], { status: number; error: string }>

const bodySchema = z.object({
  data: z.string().min(1).max(MAX_DATA_LENGTH).regex(BASE64_PATTERN),
  snapshot: z.boolean().default(false),
})
const integer = (min: number) => z.coerce.number().int().min(min)
const querySchema = z.object({
  since: integer(0).default(0),
  limit: integer(1).default(DEFAULT_LIMIT),
})
const compactSchema = z.object({ through: integer(1) })

export type LogRouteOptions = { store: Store }

export function createLogRoutes({ store }: LogRouteOptions) {
  return new Hono()
    .get("/", async (c) => {
      const credentials = await parseCredentials(c.req.header("Authorization"))
      if (!credentials) return c.json({ error: UNAUTHORIZED }, 401)
      const query = querySchema.safeParse(c.req.query())
      if (!query.success) return c.json({ error: INVALID_QUERY }, 400)
      const access = store.check(credentials.userId, credentials.secretHash)
      if (access === "unauthorized") return c.json({ error: UNAUTHORIZED }, 401)
      if (access === "deleted") return c.json({ error: ACCOUNT_DELETED }, 410)
      const { since, limit } = query.data
      const page = store.read(credentials.userId, since, Math.min(limit, MAX_LIMIT))
      return c.json({ ...page, ...store.status(credentials.userId) }, 200)
    })
    .post("/", async (c) => {
      const credentials = await parseCredentials(c.req.header("Authorization"))
      if (!credentials) return c.json({ error: UNAUTHORIZED }, 401)
      const body = bodySchema.safeParse(await c.req.json().catch(() => null))
      if (!body.success) return c.json({ error: INVALID_BODY }, 400)
      const { data, snapshot } = body.data
      const result = store.append(credentials.userId, credentials.secretHash, data, { snapshot })
      if (result.kind === "ok") return c.json({ seq: result.seq, logId: result.logId }, 201)
      const { status, error } = REFUSALS[result.kind]
      return c.json({ error }, status)
    })
    .delete("/", async (c) => {
      const credentials = await parseCredentials(c.req.header("Authorization"))
      if (!credentials) return c.json({ error: UNAUTHORIZED }, 401)
      const access = store.check(credentials.userId, credentials.secretHash)
      if (access === "deleted") return c.json({ error: ACCOUNT_DELETED }, 410)
      if (access !== "ok") return c.json({ error: UNAUTHORIZED }, 401)
      const query = compactSchema.safeParse(c.req.query())
      if (!query.success) return c.json({ error: INVALID_QUERY }, 400)
      const result = store.deleteThrough(credentials.userId, query.data.through)
      if (result.kind === "out-of-range") return c.json({ error: INVALID_QUERY }, 400)
      return c.body(null, 204)
    })
}
