import type { Db } from "@tickleaf/db"
import { z } from "zod"
import type { Vault } from "@/lib/crypto/envelope"
import { labels } from "@/lib/labels"
import type { LogScope } from "./sync-tables"

const REQUEST_TIMEOUT_MS = 15_000
const LOG_TRANSFER_TIMEOUT_MS = 120_000

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>
export type DbAccess = <Result>(task: (db: Db) => Promise<Result>) => Promise<Result>

export type SyncConfig = {
  serverUrl: string
  vault: Vault
  fetch: FetchLike
  access: DbAccess
  /** The space whose log this is; absent or null for the personal log. */
  spaceId?: LogScope
  /** An account of the same relay, shown only when signups are closed, to open this log. */
  sponsor?: Vault
  signal?: AbortSignal
  pushBatchSize?: number
  pushBatchBytes?: number
  pullPageSize?: number
}

export type SyncErrorKind =
  | "network"
  | "unauthorized"
  | "closed"
  | "deleted"
  | "quota"
  | "server"
  | "unreadable"
  | "too-large"

export class SyncError extends Error {
  constructor(
    message: string,
    readonly kind: SyncErrorKind,
  ) {
    super(message)
  }
}

const pullResponseSchema = z.object({
  cursor: z.number().int().min(0),
  hasMore: z.boolean(),
  entries: z.array(z.object({ seq: z.number().int().min(1), data: z.string() })),
  logId: z.string().min(1).nullable().optional(),
  lastSeq: z.number().int().min(0).optional(),
  usedBytes: z.number().min(0).optional(),
  maxBytes: z.number().min(0).optional(),
  /** Seconds the relay accepted to hold the request: absent on relays that cannot wait. */
  wait: z.number().min(0).optional(),
})

const pushResponseSchema = z.object({
  seq: z.number().int().min(1),
  logId: z.string().min(1).nullable().optional(),
})

export type LogPage = z.infer<typeof pullResponseSchema>
export type AcceptedEntry = z.infer<typeof pushResponseSchema>

const STATUS_MESSAGES: Record<number, string> = {
  401: labels.sync.errors.unauthorized,
  403: labels.sync.errors.registrationClosed,
  410: labels.sync.errors.accountDeleted,
  413: labels.sync.errors.quota,
  429: labels.sync.errors.tooManyRequests,
}

const STATUS_KINDS: Record<number, SyncErrorKind> = {
  401: "unauthorized",
  403: "closed",
  410: "deleted",
  413: "quota",
}

async function serverMessageOf(response: Response): Promise<string> {
  try {
    const body: unknown = await response.json()
    if (body && typeof body === "object" && "error" in body && typeof body.error === "string") return body.error
  } catch {}
  return labels.sync.errors.serverStatus(response.status)
}

async function ensureOk(response: Response): Promise<void> {
  if (response.ok) return
  const message = STATUS_MESSAGES[response.status] ?? (await serverMessageOf(response))
  throw new SyncError(message, STATUS_KINDS[response.status] ?? "server")
}

function tokenOf(vault: Vault): string {
  const { userId, secret } = vault.credentials
  return `${userId}.${secret}`
}

export function authorizationOf(vault: Vault): string {
  return `Bearer ${tokenOf(vault)}`
}

function networkError(): SyncError {
  return new SyncError(labels.sync.errors.network, "network")
}

export function requestSignal(timeoutMs: number, interruption: AbortSignal | undefined): AbortSignal {
  const timeout = AbortSignal.timeout(timeoutMs)
  // Safari before 17.4 lacks AbortSignal.any: there, an interruption takes effect at the next request.
  if (!interruption || !("any" in AbortSignal)) return timeout
  return AbortSignal.any([timeout, interruption])
}

async function send(config: SyncConfig, path: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  if (config.signal?.aborted) throw networkError()
  try {
    return await config.fetch(`${config.serverUrl}${path}`, {
      ...init,
      headers: { Authorization: authorizationOf(config.vault), "Content-Type": "application/json" },
      signal: requestSignal(timeoutMs, config.signal),
    })
  } catch {
    throw networkError()
  }
}

async function readBody(response: Response): Promise<string> {
  try {
    return await response.text()
  } catch {
    throw networkError()
  }
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

async function requestJson<Schema extends z.ZodType>(
  config: SyncConfig,
  path: string,
  init: RequestInit,
  schema: Schema,
): Promise<z.output<Schema>> {
  const response = await send(config, path, init, LOG_TRANSFER_TIMEOUT_MS)
  await ensureOk(response)
  const parsed = schema.safeParse(parseJson(await readBody(response)))
  if (!parsed.success) throw new SyncError(labels.sync.errors.invalidResponse, "server")
  return parsed.data
}

export function fetchLogPage(config: SyncConfig, since: number, limit: number, waitSeconds?: number): Promise<LogPage> {
  const wait = waitSeconds === undefined ? "" : `&wait=${waitSeconds}`
  return requestJson(config, `/api/log?since=${since}&limit=${limit}${wait}`, { method: "GET" }, pullResponseSchema)
}

function isSignupRefusal(error: unknown): boolean {
  return error instanceof SyncError && error.kind === "closed"
}

export async function appendToLog(config: SyncConfig, plain: string, snapshot: boolean): Promise<AcceptedEntry> {
  const data = await config.vault.encryptText(plain)
  const append = (sponsor?: string) => {
    const body = JSON.stringify({ data, snapshot: snapshot || undefined, sponsor })
    return requestJson(config, "/api/log", { method: "POST", body }, pushResponseSchema)
  }
  try {
    return await append()
  } catch (error) {
    if (!config.sponsor || !isSignupRefusal(error)) throw error
    return append(tokenOf(config.sponsor))
  }
}

export async function deleteLogThrough(config: SyncConfig, seq: number): Promise<void> {
  await ensureOk(await send(config, `/api/log?through=${seq}`, { method: "DELETE" }, LOG_TRANSFER_TIMEOUT_MS))
}

export async function deleteRemoteAccount(config: SyncConfig): Promise<void> {
  const response = await send(config, "/api/account", { method: "DELETE" }, REQUEST_TIMEOUT_MS)
  if (response.status !== 410) await ensureOk(response)
}
