import { RefreshCw } from "lucide-react"
import { DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator } from "@/components/ui/dropdown-menu"
import { labels } from "@/lib/labels"
import { describeSyncState, describeSyncStatus } from "@/lib/sync/sync-labels"
import { isSyncConfigured, syncNow, useSyncState } from "@/lib/sync/sync-store"
import { SyncStatusIcon } from "./sync-status-icon"

export function SyncIndicator() {
  const state = useSyncState()
  return (
    <span
      className="flex min-w-0 items-center gap-1.5 text-xs text-foreground-secondary"
      title={describeSyncState(state)}
    >
      <SyncStatusIcon state={state} />
      <span className="truncate">{describeSyncStatus(state)}</span>
    </span>
  )
}

export function SyncMenuItems() {
  const state = useSyncState()
  if (!isSyncConfigured(state)) return null
  return (
    <>
      <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
        {describeSyncState(state)}
      </DropdownMenuLabel>
      <DropdownMenuItem disabled={state.status === "syncing"} onClick={() => void syncNow()}>
        <RefreshCw />
        {labels.sync.syncNow}
      </DropdownMenuItem>
      <DropdownMenuSeparator />
    </>
  )
}
