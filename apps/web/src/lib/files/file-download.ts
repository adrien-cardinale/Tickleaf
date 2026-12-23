import type { Attachment } from "@tickleaf/core"
import { attachments, type Db, spaces } from "@tickleaf/db"
import { and, eq } from "@tickleaf/db/orm"
import { readAttachment, sha256Hex } from "./attachments"
import { allChunks, openChunk } from "./file-chunks"
import { FileError, isFileError } from "./file-error"
import { createFileLogs, type FileContext, type FileLog, type FileLogs, holdsWhole } from "./file-logs"
import type { FileStore } from "./file-store"
import { type FileRemote, fetchChunk } from "./file-transport"
import { noteReceived, provenanceOf } from "./provenance"

export type WantedFile = Pick<Attachment, "id" | "size" | "sha256" | "spaceId">
/** Called before each chunk with the number of bytes already received. */
export type TransferListener = (receivedBytes: number) => void

async function download(
  remote: FileRemote,
  remoteId: string,
  { size, sha256 }: WantedFile,
  onTransfer?: TransferListener,
): Promise<Uint8Array> {
  const bytes = new Uint8Array(size)
  let offset = 0
  for (const index of allChunks(size)) {
    onTransfer?.(offset)
    const sealed = await fetchChunk(remote, { id: remoteId, index })
    const part = await openChunk(remote.vault, { id: remoteId, size }, index, sealed)
    bytes.set(part, offset)
    offset += part.length
  }
  if ((await sha256Hex(bytes)) !== sha256) throw new FileError("corrupt")
  return bytes
}

type Whereabouts = { ids: Set<string>; spaceIds: Set<string | null> }

// A task that changes space gets new rows for the same files, and a space that changes key gets a new log:
// deleted rows and deleted spaces still tell where the content was sent.
async function whereaboutsOf(db: Db, wanted: WantedFile): Promise<Whereabouts> {
  const twins = await db
    .select({ id: attachments.id, spaceId: attachments.spaceId })
    .from(attachments)
    .where(and(eq(attachments.sha256, wanted.sha256), eq(attachments.size, wanted.size)))
  const origins = await provenanceOf(db, wanted)
  const knownSpaces = await db.select({ id: spaces.id }).from(spaces)
  return {
    ids: new Set([...origins.ids, ...twins.map(({ id }) => id)]),
    spaceIds: new Set([
      wanted.spaceId,
      ...origins.spaceIds,
      ...twins.map(({ spaceId }) => spaceId),
      null,
      ...knownSpaces.map(({ id }) => id),
    ]),
  }
}

async function downloadFrom(
  log: FileLog,
  ids: Set<string>,
  wanted: WantedFile,
  onTransfer?: TransferListener,
): Promise<Uint8Array | FileError | null> {
  let failure: FileError | null = null
  for (const id of ids) {
    if (!log.remote || !holdsWhole(log, id)) continue
    try {
      return await download(log.remote, id, wanted, onTransfer)
    } catch (error) {
      if (!(error instanceof FileError) || isFileError(error, "interrupted")) throw error
      failure = error
    }
  }
  return failure
}

type Search = {
  onTransfer?: TransferListener
  /** The only logs where to look. */
  within?: ReadonlySet<string>
}

/** Looks for the content on its own log first, then on every other log that may have received it. */
export async function downloadContent(
  { access }: FileContext,
  logs: FileLogs,
  wanted: WantedFile,
  { onTransfer, within }: Search = {},
): Promise<Uint8Array> {
  const { ids, spaceIds } = await access((db) => whereaboutsOf(db, wanted))
  let failure: FileError | null = null
  for (const spaceId of spaceIds) {
    if (within && !(spaceId !== null && within.has(spaceId))) continue
    const found = await downloadFrom(await logs.open(spaceId), ids, wanted, onTransfer)
    if (found instanceof Uint8Array) {
      await access((db) => noteReceived(db, spaceId, wanted.sha256))
      return found
    }
    failure ??= found
  }
  throw failure ?? (await logs.open(wanted.spaceId)).problem ?? new FileError("missing")
}

/** Returns false when this device has no room left: the file can still be used, but will be downloaded again. */
export async function keepContent(files: FileStore, { sha256 }: WantedFile, bytes: Uint8Array): Promise<boolean> {
  try {
    await files.put(sha256, bytes)
    return true
  } catch (error) {
    if (isFileError(error, "storage-full")) return false
    throw error
  }
}

export type LoadOptions = { signal?: AbortSignal; onTransfer?: TransferListener }

/** The content of a file, downloaded when this device does not hold it yet. Fails with a FileError. */
export async function loadAttachment(
  context: FileContext,
  attachment: WantedFile,
  { signal, onTransfer }: LoadOptions = {},
): Promise<Uint8Array> {
  const local = await readAttachment(context.files, attachment)
  if (local) return local
  const bytes = await downloadContent(context, createFileLogs(context, signal), attachment, { onTransfer })
  await keepContent(context.files, attachment, bytes)
  return bytes
}
