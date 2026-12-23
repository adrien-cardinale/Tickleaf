import type { Db } from "@tickleaf/db"
import { clearSyncSetting, writeSyncSetting } from "./sync-settings"
import { type LogScope, markAllRowsPending, PERSONAL_LOG } from "./sync-tables"

export class LogReplacedError extends Error {}

type LogPosition = { logId?: string | null; lastSeq?: number }

export function isKnownLog(knownLogId: string | null, receivedLogId: string | null | undefined): boolean {
  return receivedLogId === undefined || knownLogId === null || knownLogId === receivedLogId
}

export function continuesLog(knownLogId: string | null, cursor: number, received: LogPosition): boolean {
  if (received.lastSeq !== undefined && cursor > received.lastSeq) return false
  return isKnownLog(knownLogId, received.logId)
}

export async function rememberLogId(
  db: Db,
  logId: string | null | undefined,
  scope: LogScope = PERSONAL_LOG,
): Promise<void> {
  if (logId) await writeSyncSetting(db, "logId", logId, scope)
}

/** Reads the log again from the start, then sends back every row it lacks. */
export async function restartFromLog(
  db: Db,
  logId: string | null | undefined,
  scope: LogScope = PERSONAL_LOG,
): Promise<void> {
  await writeSyncSetting(db, "cursor", 0, scope)
  for (const name of ["compaction", "logId", "skipped"] as const) await clearSyncSetting(db, name, scope)
  await rememberLogId(db, logId, scope)
  await markAllRowsPending(db, scope)
}
