import { formatElapsed } from "@/lib/format"
import { labels } from "@/lib/labels"
import type { SyncState } from "./sync-store"

export function formatLastSync(lastAt: string | null): string {
  if (lastAt === null) return labels.sync.state.never
  return labels.sync.state.syncedAgo(formatElapsed(lastAt))
}

export function describeSyncStatus(state: SyncState): string {
  if (state.status === "local") return labels.sync.state.local
  if (state.status === "syncing") return labels.sync.state.syncing
  if (state.status === "offline") return labels.sync.state.offline
  if (state.status === "error") return labels.sync.state.error
  // What was just written leaves within seconds: a count would look like a problem.
  if (state.pendingCount > 0) return labels.sync.state.syncing
  return state.lastAt === null ? labels.sync.state.never : labels.sync.state.upToDate
}

export function isUpToDate(state: SyncState): boolean {
  return state.status === "idle" && state.pendingCount === 0 && state.lastAt !== null
}

export function describeSyncState(state: SyncState): string {
  if (state.status === "local") return labels.sync.state.local
  const status =
    state.status === "idle" && state.pendingCount > 0
      ? labels.sync.state.pending(state.pendingCount)
      : describeSyncStatus(state)
  return `${status} · ${formatLastSync(state.lastAt)}`
}
