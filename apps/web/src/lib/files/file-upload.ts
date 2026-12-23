import { attachments } from "@tickleaf/db"
import { and, eq, isNull } from "@tickleaf/db/orm"
import { readAttachment } from "./attachments"
import { allChunks, chunkCount, sealChunk, sealedChunkBytes } from "./file-chunks"
import { downloadContent, keepContent } from "./file-download"
import { FileError, isFileError } from "./file-error"
import { type FileLog, holdsWhole } from "./file-logs"
import { attempt, canTransfer, countTransfer, type FileRow, type FileSyncRun, type OpenLog } from "./file-sync-run"
import { sendChunk } from "./file-transport"
import { provenanceOf } from "./provenance"

function chunksToSend({ remoteFiles }: OpenLog, { id, size }: FileRow): number[] {
  return remoteFiles.missingChunks.get(id) ?? allChunks(size)
}

function hasRoomFor(log: OpenLog, row: FileRow): boolean {
  const { usedBytes, maxBytes, isFull } = log.remoteFiles
  const needed = chunksToSend(log, row).reduce((total, index) => total + sealedChunkBytes(row, index), 0)
  return !isFull && (maxBytes === 0 || usedBytes + needed <= maxBytes)
}

async function upload(run: FileSyncRun, log: OpenLog, row: FileRow, bytes: Uint8Array): Promise<void> {
  const { remote, remoteFiles } = log
  const total = chunkCount(row.size)
  const remaining = [...chunksToSend(log, row)]
  for (const index of [...remaining]) {
    countTransfer(run)
    await sendChunk(remote, { id: row.id, index, total }, await sealChunk(remote.vault, row.id, bytes, index))
    remaining.shift()
    remoteFiles.missingChunks.set(row.id, [...remaining])
    remoteFiles.usedBytes += sealedChunkBytes(row, index)
  }
  run.report.uploaded += 1
}

async function uploadIfRoom(run: FileSyncRun, log: OpenLog, row: FileRow, bytes: Uint8Array): Promise<void> {
  try {
    await upload(run, log, row, bytes)
  } catch (error) {
    if (isFileError(error, "quota")) log.remoteFiles.isFull = true
    throw error
  }
}

type Logs = ReadonlySet<string>

export async function downloadAndKeep(run: FileSyncRun, row: FileRow, within?: Logs): Promise<Uint8Array | null> {
  try {
    const bytes = await downloadContent(run.options, run.logs, row, { onTransfer: () => countTransfer(run), within })
    if (!(await keepContent(run.options.files, row, bytes))) run.storageFull = true
    run.report.downloaded += 1
    return bytes
  } catch (error) {
    if (!isFileError(error, "corrupt")) throw error
    run.report.corrupt.push(row.id)
    return null
  }
}

// What another log cannot give now says nothing about the relay of this file, and its owner may still send it.
export async function fetchFromElsewhere(run: FileSyncRun, row: FileRow, within?: Logs): Promise<Uint8Array | null> {
  try {
    return await downloadAndKeep(run, row, within)
  } catch (error) {
    if (!(error instanceof FileError) || isFileError(error, "interrupted")) throw error
    return null
  }
}

// Whatever this device holds, a space only gets back what it already had.
async function contentFor(run: FileSyncRun, row: FileRow): Promise<Uint8Array | null> {
  if (await mayReceive(run, row)) {
    return (await readAttachment(run.options.files, row)) ?? (await fetchFromElsewhere(run, row))
  }
  const { spaceIds } = await run.options.access((db) => provenanceOf(db, row))
  return fetchFromElsewhere(run, row, spaceIds)
}

/** False for a file that the log of the row names without this device knowing that it was ever there. */
export async function mayReceive({ options }: FileSyncRun, row: FileRow): Promise<boolean> {
  return row.spaceId === null || (await options.access((db) => provenanceOf(db, row))).isKnown
}

// A long run can outlive the key of a space: whoever was removed since then still reads the old log.
async function isStillThere({ options }: FileSyncRun, { id, spaceId }: FileRow): Promise<boolean> {
  const inLog = spaceId === null ? isNull(attachments.spaceId) : eq(attachments.spaceId, spaceId)
  const rows = await options.access((db) =>
    db
      .select({ id: attachments.id })
      .from(attachments)
      .where(and(eq(attachments.id, id), inLog)),
  )
  return rows.length > 0
}

async function sendRow(run: FileSyncRun, log: OpenLog, row: FileRow): Promise<void> {
  if (!hasRoomFor(log, row)) throw new FileError("quota")
  const bytes = await contentFor(run, row)
  if (bytes && (await isStillThere(run, row))) await uploadIfRoom(run, log, row, bytes)
}

// Smallest first: most of the files get through even when the largest does not fit.
export async function sendMissingFiles(run: FileSyncRun, log: FileLog, live: FileRow[]): Promise<void> {
  const bySize = [...live].sort((left, right) => left.size - right.size)
  for (const row of bySize) {
    if (!canTransfer(run, log)) return
    if (!holdsWhole(log, row.id)) await attempt(run, log, (openLog) => sendRow(run, openLog, row))
  }
}
