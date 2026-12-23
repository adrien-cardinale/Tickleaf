import type { SyncConfig } from "./sync-transport"

export type SyncReport = { pulled: number; pushed: number; cursor: number }

export type LogUsage = { usedBytes: number; maxBytes: number }

export type SyncRun = {
  config: SyncConfig
  report: SyncReport
  usage: LogUsage | null
  missedChanges: boolean
}

export function createSyncRun(config: SyncConfig): SyncRun {
  return { config, report: { pulled: 0, pushed: 0, cursor: 0 }, usage: null, missedChanges: false }
}
