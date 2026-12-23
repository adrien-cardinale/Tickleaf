import type { Db } from "@tickleaf/db"
import type { Vault } from "@/lib/crypto/envelope"
import { labels } from "@/lib/labels"
import { applyPayload } from "./sync-apply"
import { compactWhenBloated, pushMakingRoom } from "./sync-compaction"
import { continuesLog, LogReplacedError, rememberLogId, restartFromLog } from "./sync-log-identity"
import { createSyncRun, type LogUsage, type SyncReport, type SyncRun } from "./sync-run"
import { PAYLOAD_VERSION, payloadHeaderSchema, payloadSchema, type SyncPayload } from "./sync-schemas"
import { readSyncSettings, writeSyncSetting } from "./sync-settings"
import { markAllRowsPending } from "./sync-tables"
import { fetchLogPage, type LogPage, type SyncConfig, SyncError } from "./sync-transport"

export type { SyncReport } from "./sync-run"
export { type DbAccess, deleteRemoteAccount, type FetchLike, type SyncConfig, SyncError } from "./sync-transport"

const PULL_PAGE_SIZE = 100
const MAX_RESTARTS = 2

type DecodedEntry = { seq: number; payload: SyncPayload }

async function decryptEntry(vault: Vault, data: string): Promise<unknown> {
  try {
    return JSON.parse(await vault.decryptText(data))
  } catch {
    return undefined
  }
}

async function decodeEntry(vault: Vault, entry: { seq: number; data: string }): Promise<DecodedEntry> {
  const plain = await decryptEntry(vault, entry.data)
  if (plain === undefined) throw new SyncError(labels.sync.errors.unreadable(entry.seq), "unreadable")
  const header = payloadHeaderSchema.safeParse(plain)
  if (header.success && header.data.v > PAYLOAD_VERSION) {
    throw new SyncError(labels.sync.errors.newerVersion(entry.seq), "unreadable")
  }
  const payload = payloadSchema.safeParse(plain)
  if (!payload.success) throw new SyncError(labels.sync.errors.invalidEntry(entry.seq), "unreadable")
  return { seq: entry.seq, payload: payload.data }
}

async function decodePage(vault: Vault, page: LogPage): Promise<DecodedEntry[]> {
  const decoded: DecodedEntry[] = []
  for (const entry of page.entries) decoded.push(await decodeEntry(vault, entry))
  return decoded
}

async function recordPage(db: Db, since: number, page: LogPage, entries: DecodedEntry[]): Promise<number | null> {
  const { logId } = await readSyncSettings(db)
  if (!continuesLog(logId, since, page)) {
    await restartFromLog(db, page.logId)
    return null
  }
  await rememberLogId(db, page.logId)
  const isEmptyLog = since === 0 && entries.length === 0
  if (isEmptyLog) await markAllRowsPending(db)
  let applied = 0
  for (const entry of entries) applied += await applyPayload(db, entry.payload, entry.seq)
  await writeSyncSetting(db, "cursor", page.cursor)
  return applied
}

function usageOf({ usedBytes, maxBytes }: LogPage): LogUsage | null {
  return usedBytes === undefined || maxBytes === undefined ? null : { usedBytes, maxBytes }
}

async function pullPage(run: SyncRun): Promise<{ hasMore: boolean }> {
  const { config, report } = run
  const { cursor: since } = await config.access(readSyncSettings)
  const page = await fetchLogPage(config, since, config.pullPageSize ?? PULL_PAGE_SIZE)
  if (page.hasMore && page.cursor <= since) throw new SyncError(labels.sync.errors.invalidResponse, "server")
  const entries = await decodePage(config.vault, page)
  const applied = await config.access((db) => db.transaction((tx) => recordPage(tx, since, page, entries)))
  if (applied === null) throw new LogReplacedError()
  report.pulled += applied
  report.cursor = page.cursor
  run.usage = usageOf(page)
  return { hasMore: page.hasMore }
}

async function pullChanges(run: SyncRun): Promise<void> {
  let hasMore = true
  while (hasMore) hasMore = (await pullPage(run)).hasMore
  run.missedChanges = false
}

async function exchange(run: SyncRun): Promise<void> {
  await pullChanges(run)
  const { compacted } = await pushMakingRoom(run)
  if (compacted || run.missedChanges) await pullChanges(run)
  await compactWhenBloated(run)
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

export async function synchronize(config: SyncConfig): Promise<SyncReport> {
  const run = createSyncRun(config)
  for (let restarts = 0; !(await completesOnSameLog(run)); restarts += 1) {
    if (restarts >= MAX_RESTARTS) throw new SyncError(labels.sync.errors.invalidResponse, "server")
  }
  await config.access((db) => writeSyncSetting(db, "lastAt", new Date().toISOString()))
  return run.report
}
