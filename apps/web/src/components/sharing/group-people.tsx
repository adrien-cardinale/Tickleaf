import { MemberAvatar } from "@/components/tasks/member-avatar"
import { useMembers } from "@/lib/queries"
import { cn } from "@/lib/utils"

const MAX_SHOWN = 4

/** Who is in the group, at a glance. The names are read out by what surrounds it. */
export function GroupPeople({ spaceId, className }: { spaceId: string; className?: string }) {
  const { data: members = [] } = useMembers(spaceId)
  const hidden = members.length - MAX_SHOWN
  return (
    <span className={cn("flex shrink-0 items-center", className)} aria-hidden="true">
      {members.slice(0, MAX_SHOWN).map((member) => (
        <MemberAvatar key={member.id} member={member} decorative className="-ms-1 size-6 ring-2 ring-background" />
      ))}
      {hidden > 0 && <span className="ms-1 text-xs text-muted-foreground tabular-nums">+{hidden}</span>}
    </span>
  )
}
