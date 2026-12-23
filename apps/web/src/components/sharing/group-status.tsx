import { useIsGroupGone } from "@/lib/groups/group-queries"
import { labels } from "@/lib/labels"
import { type SpaceSyncState, useSyncState } from "@/lib/sync/sync-store"
import { cn } from "@/lib/utils"

const text = labels.share

type GroupState = { status: SpaceSyncState | undefined; isGone: boolean; isOffline: boolean }

function messageFor({ status, isGone, isOffline }: GroupState): { message: string; isProblem: boolean } {
  if (isGone) return { message: text.gone, isProblem: true }
  if (status?.state === "error") return { message: status.lastError ?? text.failed, isProblem: true }
  if (isOffline) return { message: text.offline, isProblem: false }
  return { message: status?.lastAt ? text.upToDate : text.syncing, isProblem: false }
}

/** How the group is doing with its relay. With `onlyTrouble`, nothing shows while everything works. */
export function GroupStatus({ spaceId, onlyTrouble = false }: { spaceId: string; onlyTrouble?: boolean }) {
  const sync = useSyncState()
  const status = sync.spaces.find(({ id }) => id === spaceId)
  // The group itself only finds out at its next change.
  const isOffline = sync.status === "offline" || status?.state === "offline"
  const isGone = useIsGroupGone(spaceId)
  const { message, isProblem } = messageFor({ status, isGone, isOffline })
  if (onlyTrouble && !isProblem && !isOffline) return null
  return (
    <p role="status" className={cn("text-sm", isProblem ? "text-destructive" : "text-muted-foreground")}>
      {message}
    </p>
  )
}
