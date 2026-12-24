import type { AttachmentRow, Db } from "@tickleaf/db"
import { attachments, spaces, tasks } from "@tickleaf/db"
import { eq, isNotNull } from "@tickleaf/db/orm"
import { isNotHeld } from "../services/held-moves"
import { FileError, type FileErrorKind, isFileError, MAX_FILE_BYTES } from "./file-error"
import { createFileLogs, type FileContext, type FileLog, type FileLogs, holdsWhole } from "./file-logs"

// Half of what a relay accepts per minute by default: the tasks must still get through.
const MAX_TRANSFERS = 150

export type FileSyncOptions = FileContext & {
  signal?: AbortSignal
  now?: Date
  /** Files up to this size are downloaded without being asked for. None by default. */
  prefetchBytes?: number
  maxTransfers?: number
  /** Files not to prefetch, typically those that a previous run reported as corrupt. */
  skip?: ReadonlySet<string>
}

export type FileLogState = { spaceId: string | null; state: "ok" | "local" | FileErrorKind; message: string | null }

export type FileSyncReport = {
  uploaded: number
  downloaded: number
  removed: number
  /** Held by this device, not known to be entirely on their relay yet. */
  waiting: string[]
  /** Neither on this device nor known to be on their relay: another member may still send them. */
  missing: string[]
  corrupt: string[]
  logs: FileLogState[]
  /** The run stopped early to spare the relay: call again in a minute. */
  hasMore: boolean
}

/** `isHeld`: my other devices still show the file here, until the group it moved to has it. */
export type FileRow = AttachmentRow & { removedAt: string | null; isHeld: boolean }
type RetiredSpace = { id: string; removedAt: string | null }

export type OpenLog = FileLog & { [Key in "remote" | "remoteFiles"]: NonNullable<FileLog[Key]> }

export type FileSyncRun = {
  options: FileSyncOptions
  logs: FileLogs
  now: number
  rows: FileRow[]
  retiredSpaces: RetiredSpace[]
  transfersLeft: number
  storageFull: boolean
  report: FileSyncReport
}

class PausedError extends Error {}

// What a relay accepts as the id of a file.
const FILE_ID = /^[\w-]{8,64}$/

// Rows of a shared list come from other people: one that no relay could hold must not stop or exhaust the exchange.
function isTransferable({ id, size }: FileRow): boolean {
  return FILE_ID.test(id) && size <= MAX_FILE_BYTES
}

export async function readFileRows(db: Db): Promise<FileRow[]> {
  const rows = await db
    .select({ attachment: attachments, taskDeletedAt: tasks.deletedAt, isNotHeld: isNotHeld(attachments) })
    .from(attachments)
    .leftJoin(tasks, eq(tasks.id, attachments.taskId))
  return rows.map(({ attachment, taskDeletedAt, isNotHeld: mayGo }) => ({
    ...attachment,
    removedAt: attachment.deletedAt ?? taskDeletedAt,
    isHeld: !mayGo,
  }))
}

function readRetiredSpaces(db: Db): Promise<RetiredSpace[]> {
  return db.select({ id: spaces.id, removedAt: spaces.deletedAt }).from(spaces).where(isNotNull(spaces.deletedAt))
}

export async function createFileSyncRun(options: FileSyncOptions): Promise<FileSyncRun> {
  return {
    options,
    logs: createFileLogs(options, options.signal),
    now: (options.now ?? new Date()).getTime(),
    rows: (await options.access(readFileRows)).filter(isTransferable),
    retiredSpaces: await options.access(readRetiredSpaces),
    transfersLeft: options.maxTransfers ?? MAX_TRANSFERS,
    storageFull: false,
    report: {
      uploaded: 0,
      downloaded: 0,
      removed: 0,
      waiting: [],
      missing: [],
      corrupt: [],
      logs: [],
      hasMore: false,
    },
  }
}

export function isLive({ removedAt }: FileRow): boolean {
  return removedAt === null
}

export function isRemovedFor(run: FileSyncRun, { removedAt }: { removedAt: string | null }, delayMs: number): boolean {
  return removedAt !== null && run.now - Date.parse(removedAt) > delayMs
}

export function countTransfer(run: FileSyncRun): void {
  if (run.transfersLeft <= 0) throw new PausedError()
  run.transfersLeft -= 1
}

export function canTransfer(run: FileSyncRun, log: FileLog): log is OpenLog {
  return log.remote !== null && log.remoteFiles !== null && !run.report.hasMore
}

export async function pauseWhenSpent(run: FileSyncRun, task: () => Promise<void>): Promise<void> {
  try {
    await task()
  } catch (error) {
    if (!(error instanceof PausedError)) throw error
    run.report.hasMore = true
  }
}

/** Runs a step of the exchange with one relay. A failure ends the exchange with that relay, not with the others. */
export async function attempt(run: FileSyncRun, log: FileLog, step: (log: OpenLog) => Promise<void>): Promise<void> {
  if (!canTransfer(run, log)) return
  try {
    await pauseWhenSpent(run, () => step(log))
  } catch (error) {
    if (!(error instanceof FileError) || isFileError(error, "interrupted")) throw error
    log.problem = error
    if (error.kind !== "quota") Object.assign(log, { remoteFiles: null })
  }
}

/** True while a live row with the same content is not known to be whole on its own log: it may come from here. */
export async function isStillNeeded(run: FileSyncRun, { sha256, size }: FileRow): Promise<boolean> {
  const twins = run.rows.filter((row) => isLive(row) && row.sha256 === sha256 && row.size === size)
  for (const twin of twins) if (!holdsWhole(await run.logs.open(twin.spaceId), twin.id)) return true
  return false
}
