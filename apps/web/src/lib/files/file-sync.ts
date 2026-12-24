import { filesSetAside } from "@/lib/sharing/left-spaces"
import { contentQueue } from "./attachments"
import { type FileLog, holdsWhole } from "./file-logs"
import {
  attempt,
  canTransfer,
  countTransfer,
  createFileSyncRun,
  type FileLogState,
  type FileRow,
  type FileSyncOptions,
  type FileSyncReport,
  type FileSyncRun,
  isLive,
  isRemovedFor,
  isStillNeeded,
  type OpenLog,
  pauseWhenSpent,
  readFileRows,
} from "./file-sync-run"
import { deleteRemoteFile, listRemoteFiles } from "./file-transport"
import { downloadAndKeep, fetchFromElsewhere, mayReceive, sendMissingFiles } from "./file-upload"

export type { FileLogState, FileSyncOptions, FileSyncReport } from "./file-sync-run"

const HOUR_MS = 60 * 60 * 1000
export const REMOVED_FILE_RETENTION_MS = 7 * 24 * HOUR_MS
const RETENTION_WHEN_FULL_MS = HOUR_MS
const RETIRED_SPACE_WATCH_MS = 60 * 24 * HOUR_MS

async function prefetchRow(run: FileSyncRun, row: FileRow): Promise<void> {
  if (!(await run.options.files.has(row.sha256))) await downloadAndKeep(run, row)
}

async function prefetch(run: FileSyncRun, log: FileLog, live: FileRow[]): Promise<void> {
  const { prefetchBytes = 0, skip } = run.options
  if (prefetchBytes <= 0) return
  const wanted = live.filter((row) => row.size <= prefetchBytes && !skip?.has(row.id) && holdsWhole(log, row.id))
  for (const row of wanted) {
    if (!canTransfer(run, log) || run.storageFull) return
    await attempt(run, log, () => prefetchRow(run, row))
  }
}

async function removeFromRelay(run: FileSyncRun, log: OpenLog, id: string): Promise<void> {
  countTransfer(run)
  await deleteRemoteFile(log.remote, id)
  log.remoteFiles.missingChunks.delete(id)
  run.report.removed += 1
}

async function removeExpired(run: FileSyncRun, log: OpenLog, rows: FileRow[], retentionMs: number): Promise<void> {
  for (const row of rows) {
    const isRemovable = log.remoteFiles.missingChunks.has(row.id) && isRemovedFor(run, row, retentionMs)
    if (isRemovable && !row.isHeld && !(await isStillNeeded(run, row))) await removeFromRelay(run, log, row.id)
  }
}

// A deleted file normally stays a week, but not at the expense of the files still to send.
async function makeRoom(run: FileSyncRun, log: OpenLog, rows: FileRow[]): Promise<void> {
  const removedBefore = run.report.removed
  await removeExpired(run, log, rows, RETENTION_WHEN_FULL_MS)
  if (run.report.removed === removedBefore) return
  Object.assign(log.remoteFiles, await listRemoteFiles(log.remote))
  log.problem = null
}

async function reportUnsent(run: FileSyncRun, log: FileLog, live: FileRow[]): Promise<void> {
  for (const row of live) {
    if (holdsWhole(log, row.id)) continue
    const isHere = (await run.options.files.has(row.sha256)) && (await mayReceive(run, row))
    run.report[isHere ? "waiting" : "missing"].push(row.id)
  }
}

function stateOf({ spaceId, remote, problem }: FileLog): FileLogState {
  if (problem) return { spaceId, state: problem.kind, message: problem.message }
  return { spaceId, state: remote ? "ok" : "local", message: null }
}

// A task that left a shared list for one without a relay for files: this device must hold its files itself.
async function gatherFiles(run: FileSyncRun, log: FileLog, live: FileRow[]): Promise<void> {
  if (log.remote !== null && log.problem?.kind !== "unsupported") return
  for (const row of live) {
    if (run.report.hasMore || run.storageFull) return
    if (await run.options.files.has(row.sha256)) continue
    await pauseWhenSpent(run, async () => void (await fetchFromElsewhere(run, row)))
  }
}

async function syncLog(run: FileSyncRun, spaceId: string | null): Promise<void> {
  const log = await run.logs.open(spaceId)
  const rows = run.rows.filter((row) => row.spaceId === spaceId)
  const live = rows.filter(isLive)
  await gatherFiles(run, log, live)
  await sendMissingFiles(run, log, live)
  if (log.problem?.kind === "quota") {
    await attempt(run, log, (openLog) => makeRoom(run, openLog, rows))
    if (log.problem === null) await sendMissingFiles(run, log, live)
  }
  await attempt(run, log, (openLog) => removeExpired(run, openLog, rows, REMOVED_FILE_RETENTION_MS))
  await prefetch(run, log, live)
  await reportUnsent(run, log, live)
  run.report.logs.push(stateOf(log))
}

async function isSuperseded(run: FileSyncRun, log: OpenLog, row: FileRow): Promise<boolean> {
  if (row.spaceId === log.spaceId) return false
  if (isRemovedFor(run, row, REMOVED_FILE_RETENTION_MS)) return !(await isStillNeeded(run, row))
  return holdsWhole(await run.logs.open(row.spaceId), row.id)
}

// The log of a space whose key was replaced: a removed member can still read it, so its files leave once sent again.
async function emptyRetiredSpace(run: FileSyncRun, log: OpenLog): Promise<void> {
  for (const row of run.rows) {
    if (log.remoteFiles.missingChunks.has(row.id) && (await isSuperseded(run, log, row))) {
      await removeFromRelay(run, log, row.id)
    }
  }
}

async function emptyRetiredSpaces(run: FileSyncRun): Promise<void> {
  for (const space of run.retiredSpaces) {
    if (!isRemovedFor(run, space, REMOVED_FILE_RETENTION_MS)) continue
    if (isRemovedFor(run, space, RETIRED_SPACE_WATCH_MS)) continue
    const log = await run.logs.open(space.id)
    await attempt(run, log, (openLog) => emptyRetiredSpace(run, openLog))
  }
}

// Reads the rows again: a file may have been added or restored during the transfers.
function cleanDevice(run: FileSyncRun): Promise<void> {
  const { access, files } = run.options
  return contentQueue(async () => {
    const rows = await access(readFileRows)
    const kept = rows.filter((row) => !isRemovedFor(run, row, REMOVED_FILE_RETENTION_MS))
    const setAside = await access(filesSetAside)
    await files.retainOnly?.([...new Set([...kept.map(({ sha256 }) => sha256), ...setAside])])
  })
}

/** Exchanges the files with the relay of each log. Meant to run after the logs themselves are synchronized. */
export async function syncFiles(options: FileSyncOptions): Promise<FileSyncReport> {
  const run = await createFileSyncRun(options)
  for (const spaceId of new Set(run.rows.map((row) => row.spaceId))) await syncLog(run, spaceId)
  await emptyRetiredSpaces(run)
  await cleanDevice(run)
  return run.report
}
