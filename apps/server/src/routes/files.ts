import { type Context, Hono, type MiddlewareHandler } from "hono"
import { z } from "zod"
import { parseCredentials } from "../auth"
import { MAX_CHUNK_BYTES, MAX_FILE_CHUNKS, type PutChunkResult } from "../file-store"
import type { Store } from "../store"
import {
  ACCOUNT_DELETED,
  INVALID_BODY,
  INVALID_QUERY,
  REFUSALS as LOG_REFUSALS,
  QUOTA_EXCEEDED,
  SERVER_FULL,
  UNAUTHORIZED,
} from "./refusals"

const DEFAULT_LIMIT = 500
const MAX_LIMIT = 1000
const CHUNK_NOT_FOUND = "Morceau de fichier introuvable"
const UNKNOWN_ACCOUNT = "Aucun journal ne correspond à ces identifiants"
const WRONG_TOTAL = "Ce fichier a déjà un autre nombre de morceaux"
const CHUNK_TOO_LARGE = "Morceau de fichier trop volumineux"

const REFUSALS = {
  "unknown-account": { status: 409, error: UNKNOWN_ACCOUNT },
  "wrong-total": { status: 400, error: WRONG_TOTAL },
  "quota-exceeded": { status: 413, error: QUOTA_EXCEEDED },
  "server-full": { status: 413, error: SERVER_FULL },
} as const satisfies Record<Exclude<PutChunkResult, "ok">, { status: number; error: string }>

const fileId = z.string().regex(/^[A-Za-z0-9_-]{8,64}$/)
const chunkIndex = z.coerce
  .number()
  .int()
  .min(0)
  .max(MAX_FILE_CHUNKS - 1)
const chunkSchema = z.object({ id: fileId, index: chunkIndex })
const uploadSchema = chunkSchema
  .extend({ total: z.coerce.number().int().min(1).max(MAX_FILE_CHUNKS) })
  .refine(({ index, total }) => index < total)
const listSchema = z.object({
  after: fileId.or(z.literal("")).default(""),
  limit: z.coerce.number().int().min(1).default(DEFAULT_LIMIT),
})

type FilesEnv = { Variables: { userId: string } }

function requireAccount(store: Store): MiddlewareHandler<FilesEnv> {
  return async (c, next) => {
    const credentials = await parseCredentials(c.req.header("Authorization"))
    if (!credentials) return c.json({ error: UNAUTHORIZED }, 401)
    const access = store.check(credentials.userId, credentials.secretHash)
    if (access === "unauthorized") return c.json({ error: UNAUTHORIZED }, 401)
    if (access === "deleted" || access === "expired") return c.json({ error: ACCOUNT_DELETED }, 410)
    if (store.isInvitation(credentials.userId)) {
      const { status, error } = LOG_REFUSALS["written-once"]
      return c.json({ error }, status)
    }
    c.set("userId", credentials.userId)
    return next()
  }
}

async function readBody(c: Context): Promise<Uint8Array<ArrayBuffer> | null> {
  try {
    return new Uint8Array(await c.req.arrayBuffer())
  } catch {
    return null
  }
}

export function createFileRoutes(store: Store) {
  return new Hono<FilesEnv>()
    .use(requireAccount(store))
    .get("/", (c) => {
      const query = listSchema.safeParse(c.req.query())
      if (!query.success) return c.json({ error: INVALID_QUERY }, 400)
      const { after, limit } = query.data
      return c.json(store.files.list(c.get("userId"), after, Math.min(limit, MAX_LIMIT)), 200)
    })
    .put("/:id/chunks/:index", async (c) => {
      const position = uploadSchema.safeParse({ ...c.req.param(), total: c.req.query("total") })
      if (!position.success) return c.json({ error: INVALID_QUERY }, 400)
      const data = await readBody(c)
      if (!data || data.length === 0) return c.json({ error: INVALID_BODY }, 400)
      if (data.length > MAX_CHUNK_BYTES) return c.json({ error: CHUNK_TOO_LARGE }, 400)
      const { id, index, total } = position.data
      const result = store.files.putChunk(c.get("userId"), { fileId: id, index, total }, data)
      if (result === "ok") return c.body(null, 204)
      const { status, error } = REFUSALS[result]
      return c.json({ error }, status)
    })
    .get("/:id/chunks/:index", (c) => {
      const position = chunkSchema.safeParse(c.req.param())
      if (!position.success) return c.json({ error: INVALID_QUERY }, 400)
      const data = store.files.readChunk(c.get("userId"), position.data.id, position.data.index)
      if (!data) return c.json({ error: CHUNK_NOT_FOUND }, 404)
      return c.body(new Uint8Array(data), 200, {
        "Content-Type": "application/octet-stream",
        "Cache-Control": "no-store",
      })
    })
    .delete("/:id", (c) => {
      const id = fileId.safeParse(c.req.param("id"))
      if (!id.success) return c.json({ error: INVALID_QUERY }, 400)
      store.files.delete(c.get("userId"), id.data)
      return c.body(null, 204)
    })
}
