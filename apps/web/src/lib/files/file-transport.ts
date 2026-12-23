import { z } from "zod"
import { labels } from "@/lib/labels"
import { authorizationOf, requestSignal, type SyncConfig } from "@/lib/sync/sync-transport"
import { FileError, type FileErrorKind, isFileError } from "./file-error"

const LIST_TIMEOUT_MS = 30_000
const CHUNK_TIMEOUT_MS = 120_000
const RETRY_DELAYS_MS = [500, 2_000]

export type FileRemote = Pick<SyncConfig, "serverUrl" | "vault" | "fetch" | "signal"> & {
  retryDelaysMs?: readonly number[]
}

export type RemoteFiles = {
  /** For each file the relay holds, the chunks still to send: none once it is complete. */
  missingChunks: Map<string, number[]>
  usedBytes: number
  maxBytes: number
  /** The relay refused a chunk for lack of room, whatever its quota says. */
  isFull: boolean
}

const pageSchema = z.object({
  files: z.array(z.object({ id: z.string(), missing: z.array(z.number().int().min(0)) })),
  next: z.string().nullable(),
  usedBytes: z.number().min(0),
  maxBytes: z.number().min(0),
})

const STATUS_KINDS: Record<number, FileErrorKind> = {
  401: "unauthorized",
  404: "missing",
  409: "waiting",
  410: "deleted",
  413: "quota",
  429: "busy",
}

function errorOf({ status }: Response): FileError {
  const kind = STATUS_KINDS[status]
  return kind ? new FileError(kind) : new FileError("server", labels.sync.errors.serverStatus(status))
}

function unreachable({ signal }: FileRemote): FileError {
  return new FileError(signal?.aborted ? "interrupted" : "network")
}

async function request(remote: FileRemote, path: string, init: RequestInit, timeoutMs: number): Promise<Uint8Array> {
  if (remote.signal?.aborted) throw unreachable(remote)
  let response: Response
  let body: Uint8Array
  try {
    response = await remote.fetch(`${remote.serverUrl}/api/files${path}`, {
      ...init,
      headers: { Authorization: authorizationOf(remote.vault), "Content-Type": "application/octet-stream" },
      signal: requestSignal(timeoutMs, remote.signal),
    })
    body = new Uint8Array(await response.arrayBuffer())
  } catch {
    throw unreachable(remote)
  }
  if (!response.ok) throw errorOf(response)
  return body
}

async function withRetries<Result>(remote: FileRemote, task: () => Promise<Result>): Promise<Result> {
  for (const delay of remote.retryDelaysMs ?? RETRY_DELAYS_MS) {
    try {
      return await task()
    } catch (error) {
      if (!isFileError(error, "network") && !isFileError(error, "server")) throw error
      await new Promise((resolve) => setTimeout(resolve, delay))
    }
  }
  return task()
}

function parsePage(body: Uint8Array) {
  try {
    return pageSchema.parse(JSON.parse(new TextDecoder().decode(body)))
  } catch {
    throw new FileError("server")
  }
}

async function fetchPage(remote: FileRemote, after: string) {
  try {
    return parsePage(await request(remote, `?after=${after}`, { method: "GET" }, LIST_TIMEOUT_MS))
  } catch (error) {
    // Relays older than the files answer 404 to the whole route.
    if (isFileError(error, "missing")) throw new FileError("unsupported")
    throw error
  }
}

export async function listRemoteFiles(remote: FileRemote): Promise<RemoteFiles> {
  const missingChunks = new Map<string, number[]>()
  let after = ""
  for (;;) {
    const { files, next, usedBytes, maxBytes } = await fetchPage(remote, after)
    for (const file of files) missingChunks.set(file.id, file.missing)
    if (next === null) return { missingChunks, usedBytes, maxBytes, isFull: false }
    if (next <= after) throw new FileError("server")
    after = next
  }
}

export type RemoteChunk = { id: string; index: number }

export async function sendChunk(
  remote: FileRemote,
  { id, index, total }: RemoteChunk & { total: number },
  sealed: Uint8Array,
): Promise<void> {
  const init = { method: "PUT", body: sealed as Uint8Array<ArrayBuffer> }
  await withRetries(remote, () => request(remote, `/${id}/chunks/${index}?total=${total}`, init, CHUNK_TIMEOUT_MS))
}

export function fetchChunk(remote: FileRemote, { id, index }: RemoteChunk): Promise<Uint8Array> {
  return withRetries(remote, () => request(remote, `/${id}/chunks/${index}`, { method: "GET" }, CHUNK_TIMEOUT_MS))
}

export async function deleteRemoteFile(remote: FileRemote, id: string): Promise<void> {
  await request(remote, `/${id}`, { method: "DELETE" }, LIST_TIMEOUT_MS)
}
