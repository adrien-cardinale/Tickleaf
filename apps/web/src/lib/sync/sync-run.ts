import type { LogScope } from "./sync-tables"
import type { SyncConfig } from "./sync-transport"

/** `attachments`: rows of attached files among the received and sent ones, whose content travels apart. */
export type SyncReport = { pulled: number; pushed: number; cursor: number; attachments: number }

export const EMPTY_REPORT: SyncReport = { pulled: 0, pushed: 0, cursor: 0, attachments: 0 }

export type LogUsage = { usedBytes: number; maxBytes: number }

export type SyncRun = {
  config: SyncConfig
  scope: LogScope
  report: SyncReport
  usage: LogUsage | null
  missedChanges: boolean
  /** The space moved to a new key: this log is closed. */
  rotated: boolean
  /** Pending rows that no entry can hold. */
  oversized: number
}

export function createSyncRun(config: SyncConfig): SyncRun {
  return {
    config,
    scope: config.spaceId ?? null,
    report: { ...EMPTY_REPORT },
    usage: null,
    missedChanges: false,
    rotated: false,
    oversized: 0,
  }
}
