import type { Db } from "@tickleaf/db"
import type { Vault } from "@/lib/crypto/envelope"
import { labels } from "@/lib/labels"
import {
  isCut,
  isGone,
  isRotationByMember,
  type Rotation,
  readRotation,
  recordCut,
  recordGone,
  recordRotation,
  rotationOf,
} from "@/lib/sharing/rotation-notice"
import { releaseHeldMoves } from "../services/held-moves"
import { followHeldOriginals } from "./held-originals"
import { noteMergedLists, repairNotedLists } from "./repair-merged-lists"
import { applyEntry } from "./sync-apply"
import { compactWhenBloated, pushMakingRoom } from "./sync-compaction"
import { continuesLog, LogReplacedError, rememberLogId, restartFromLog } from "./sync-log-identity"
import { decodePayload } from "./sync-payload"
import { createSyncRun, type LogUsage, type SyncReport, type SyncRun } from "./sync-run"
import { PAYLOAD_VERSION, type SyncPayload } from "./sync-schemas"
import { clearSyncSetting, readSyncSettings, writeSyncSetting } from "./sync-settings"
import { type LogScope, markAllRowsPending } from "./sync-tables"
import { fetchLogPage, type LogPage, type SyncConfig, SyncError } from "./sync-transport"

export type { SyncReport } from "./sync-run"
export { type DbAccess, deleteRemoteAccount, type FetchLike, type SyncConfig, SyncError } from "./sync-transport"

const PULL_PAGE_SIZE = 100
const MAX_RESTARTS = 2

type DecodedEntry = { seq: number; payload: SyncPayload; partial: boolean }
/** `rotation` closes the log after these entries, if whoever wrote it is a member at that point. */
type LogPart = { entries: DecodedEntry[]; rotation: Rotation | null }
/** `failure`: what follows a change of key only has to be readable when that change counts for nothing. */
type DecodedPage = { parts: LogPart[]; failure: unknown }
type RecordedPage = { applied: number; entries: DecodedEntry[]; rotated: boolean }

async function decryptEntry(vault: Vault, data: string): Promise<unknown> {
  try {
    return JSON.parse(await vault.decryptText(data))
  } catch {
    return undefined
  }
}

// Anything can come from the members of a space: what makes no sense there is dropped, so that nobody can block the
// others with it. In the personal log it means that something is wrong, and nothing is applied after it.
function decodeEntry(seq: number, plain: unknown, scope: LogScope): DecodedEntry | null {
  const decoded = plain === undefined ? null : decodePayload(plain)
  if (decoded?.kind === "newer") throw new SyncError(labels.sync.errors.newerVersion(seq), "unreadable")
  if (decoded?.kind === "ok") return { seq, payload: decoded.payload, partial: decoded.partial }
  if (scope !== null) return null
  const messages = labels.sync.errors
  throw new SyncError(decoded === null ? messages.unreadable(seq) : messages.invalidEntry(seq), "unreadable")
}

async function decodePage(vault: Vault, page: LogPage, scope: LogScope): Promise<DecodedPage> {
  const parts: LogPart[] = []
  let entries: DecodedEntry[] = []
  let failure: unknown
  for (const { seq, data } of page.entries) {
    const plain = await decryptEntry(vault, data)
    const rotation = scope === null ? null : readRotation(plain)
    if (rotation) {
      parts.push({ entries, rotation })
      entries = []
      continue
    }
    try {
      const entry = decodeEntry(seq, plain, scope)
      if (entry) entries.push(entry)
    } catch (error) {
      if (parts.length === 0) throw error
      failure = error
      break
    }
  }
  return { parts: [...parts, { entries, rotation: null }], failure }
}

async function applyEntries(db: Db, scope: LogScope, entries: DecodedEntry[]): Promise<number> {
  let applied = 0
  let skipped = false
  for (const { seq, payload, partial } of entries) {
    const result = await applyEntry(db, payload, seq, scope)
    applied += result.applied
    skipped ||= partial || result.ignored > 0
  }
  if (skipped) await writeSyncSetting(db, "skipped", PAYLOAD_VERSION, scope)
  return applied
}

function startsAfterGap(since: number, { entries: [first] }: LogPage): boolean {
  return first !== undefined && first.seq !== since + 1
}

/** Applies the entries up to the change of key that closes the log, if there is one. */
async function applyParts(db: Db, scope: LogScope, { parts, failure }: DecodedPage): Promise<RecordedPage> {
  const recorded: RecordedPage = { applied: 0, entries: [], rotated: false }
  for (const { entries, rotation } of parts) {
    recorded.applied += await applyEntries(db, scope, entries)
    recorded.entries.push(...entries)
    if (scope === null || rotation === null) continue
    // In a log cut short, the row that makes its author a member may be missing: maintainSpaces decides.
    if (!(await isCut(db, scope)) && !(await isRotationByMember(db, scope, rotation))) continue
    await recordRotation(db, scope, rotation)
    return { ...recorded, rotated: true }
  }
  if (failure !== undefined) throw failure
  return recorded
}

async function recordPage(
  db: Db,
  scope: LogScope,
  since: number,
  page: LogPage,
  decoded: DecodedPage,
): Promise<RecordedPage | null> {
  const { logId } = await readSyncSettings(db, scope)
  if (!continuesLog(logId, since, page)) {
    await restartFromLog(db, page.logId, scope)
    return null
  }
  await rememberLogId(db, page.logId, scope)
  const isEmptyLog = since === 0 && page.entries.length === 0
  if (isEmptyLog) await markAllRowsPending(db, scope)
  // Whoever was removed from a space can still erase the notice that closes its log.
  if (scope !== null && startsAfterGap(since, page)) await recordCut(db, scope)
  const recorded = await applyParts(db, scope, decoded)
  const payloads = recorded.entries.map(({ payload }) => payload)
  if (scope === null) await followHeldOriginals(db, payloads)
  // The group may have accepted a copy without this device getting the answer: the copy comes back then.
  else await releaseHeldMoves(db)
  if (scope !== null && recorded.applied > 0) await noteMergedLists(db, scope, payloads)
  await writeSyncSetting(db, "cursor", page.cursor, scope)
  return recorded
}

function usageOf({ usedBytes, maxBytes }: LogPage): LogUsage | null {
  return usedBytes === undefined || maxBytes === undefined ? null : { usedBytes, maxBytes }
}

async function pullPage(run: SyncRun): Promise<{ hasMore: boolean }> {
  const { config, report, scope } = run
  const { cursor: since } = await config.access((db) => readSyncSettings(db, scope))
  const page = await fetchLogPage(config, since, config.pullPageSize ?? PULL_PAGE_SIZE)
  if (page.hasMore && page.cursor <= since) throw new SyncError(labels.sync.errors.invalidResponse, "server")
  const decoded = await decodePage(config.vault, page, scope)
  const recorded = await config.access((db) => db.transaction((tx) => recordPage(tx, scope, since, page, decoded)))
  if (recorded === null) throw new LogReplacedError()
  report.pulled += recorded.applied
  for (const { payload } of recorded.entries) report.attachments += payload.attachments.length
  report.cursor = page.cursor
  run.usage = usageOf(page)
  run.rotated = recorded.rotated
  return { hasMore: page.hasMore && !run.rotated }
}

async function pullChanges(run: SyncRun): Promise<void> {
  let hasMore = true
  while (hasMore) hasMore = (await pullPage(run)).hasMore
  run.missedChanges = false
}

async function mayPush({ config, scope, rotated }: SyncRun): Promise<boolean> {
  if (rotated) return false
  return scope === null || !(await config.access((db) => isCut(db, scope)))
}

/** Only when everything was read, and when the others will receive it. */
async function repairLists({ config, scope, report }: SyncRun): Promise<number> {
  if (scope === null) return 0
  const repaired = await config.access((db) => db.transaction((tx) => repairNotedLists(tx, scope)))
  report.pulled += repaired
  return repaired
}

async function exchange(run: SyncRun): Promise<void> {
  await pullChanges(run)
  if (!(await mayPush(run))) return
  await repairLists(run)
  const { compacted } = await pushMakingRoom(run)
  if (compacted || run.missedChanges) {
    await pullChanges(run)
    if ((await mayPush(run)) && (await repairLists(run)) > 0) await pushMakingRoom(run)
  }
  if (await mayPush(run)) await compactWhenBloated(run)
}

async function completesOnSameLog(run: SyncRun): Promise<boolean> {
  try {
    await exchange(run)
    return true
  } catch (error) {
    if (error instanceof LogReplacedError) return false
    throw error
  }
}

// An update of the app can store what the previous version had to skip: the log is read again to find it.
async function rereadAfterUpgrade(db: Db, scope: LogScope): Promise<void> {
  const { skipped } = await readSyncSettings(db, scope)
  if (skipped === null || skipped >= PAYLOAD_VERSION) return
  await writeSyncSetting(db, "cursor", 0, scope)
  await clearSyncSetting(db, "skipped", scope)
}

/** The log of a space is closed once its key was replaced or the relay deleted it. */
export async function isLogClosed(db: Db, scope: LogScope): Promise<boolean> {
  return scope !== null && ((await rotationOf(db, scope)) !== null || (await isGone(db, scope)))
}

async function exchangeAll(run: SyncRun): Promise<void> {
  for (let restarts = 0; !(await completesOnSameLog(run)); restarts += 1) {
    if (restarts >= MAX_RESTARTS) throw new SyncError(labels.sync.errors.invalidResponse, "server")
  }
}

async function noteDeletedSpace({ config, scope }: SyncRun, error: unknown): Promise<void> {
  if (scope === null || !(error instanceof SyncError) || error.kind !== "deleted") return
  await config.access((db) => recordGone(db, scope))
}

/** Synchronizes one log: the personal one, or that of `config.spaceId`. */
export async function synchronize(config: SyncConfig): Promise<SyncReport> {
  const run = createSyncRun(config)
  const { scope } = run
  if (await config.access((db) => isLogClosed(db, scope))) return run.report
  await config.access((db) => rereadAfterUpgrade(db, scope))
  try {
    await exchangeAll(run)
  } catch (error) {
    await noteDeletedSpace(run, error)
    throw error
  }
  await config.access((db) => writeSyncSetting(db, "lastAt", new Date().toISOString(), scope))
  if (run.oversized > 0) throw new SyncError(labels.sync.errors.tooLarge(run.oversized), "too-large")
  return run.report
}

export type LogNews = "changed" | "known" | "quiet" | "unheld"

/**
 * Waits for the relay to announce something new in a log. `known`: the entry was already here, usually because this
 * device sent it. `unheld`: the relay answered without waiting.
 */
export async function waitForNews(config: SyncConfig, waitSeconds: number): Promise<LogNews> {
  const scope = config.spaceId ?? null
  const readPosition = () => config.access((db) => readSyncSettings(db, scope))
  const { cursor: since } = await readPosition()
  const page = await fetchLogPage(config, since, 1, waitSeconds)
  // Read again: the entry that woke this request may well be the one this device just sent.
  const { cursor, logId } = await readPosition()
  if (page.cursor > cursor || !continuesLog(logId, since, page)) return "changed"
  if (page.cursor > since) return "known"
  return page.wait !== undefined && page.wait > 0 ? "quiet" : "unheld"
}
