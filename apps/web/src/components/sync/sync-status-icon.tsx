import { Cloud, CloudAlert, CloudOff, RefreshCw } from "lucide-react"
import { isUpToDate } from "@/lib/sync/sync-labels"
import type { SyncState } from "@/lib/sync/sync-store"

export function SyncStatusIcon({ state }: { state: SyncState }) {
  if (state.status === "syncing") return <RefreshCw className="size-3 shrink-0 animate-spin" />
  if (state.status === "error") return <CloudAlert className="size-3 shrink-0 text-destructive" />
  if (state.status === "offline" || state.status === "local") return <CloudOff className="size-3 shrink-0" />
  if (isUpToDate(state))
    return <span data-slot="sync-dot" className="size-1.5 shrink-0 rounded-full bg-status-ok" aria-hidden="true" />
  return <Cloud className="size-3 shrink-0" />
}
