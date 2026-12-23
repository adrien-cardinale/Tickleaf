import type { Db } from "@tickleaf/db"
import { clearSyncSetting, writeSyncSetting } from "./sync-settings"
import { markAllRowsPending } from "./sync-tables"

export class LogReplacedError extends Error {}

type LogPosition = { logId?: string | null; lastSeq?: number }

export function isKnownLog(knownLogId: string | null, receivedLogId: string | null | undefined): boolean {
  return receivedLogId === undefined || knownLogId === null || knownLogId === receivedLogId
}

export function continuesLog(knownLogId: string | null, cursor: number, received: LogPosition): boolean {
  if (received.lastSeq !== undefined && cursor > received.lastSeq) return false
  return isKnownLog(knownLogId, received.logId)
}

export async function rememberLogId(db: Db, logId: string | null | undefined): Promise<void> {
  if (logId) await writeSyncSetting(db, "logId", logId)
}

export async function restartFromLog(db: Db, logId: string | null | undefined): Promise<void> {
  await writeSyncSetting(db, "cursor", 0)
  await clearSyncSetting(db, "compaction")
  await clearSyncSetting(db, "logId")
  await rememberLogId(db, logId)
  await markAllRowsPending(db)
}
