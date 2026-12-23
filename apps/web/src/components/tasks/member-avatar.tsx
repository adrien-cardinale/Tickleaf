import type { Member } from "@tickleaf/core"
import { PROJECT_COLOR_CLASSES } from "@/components/project-dot"
import { initials } from "@/lib/initials"
import { labels } from "@/lib/labels"
import { cn } from "@/lib/utils"

type MemberAvatarProps = { member: Member; decorative?: boolean; className?: string }

export function MemberAvatar({ member, decorative = false, className }: MemberAvatarProps) {
  const label = labels.assignee.onTask(member.name)
  const naming = decorative ? { "aria-hidden": true } : { role: "img", "aria-label": label, title: label }
  return (
    <span
      {...naming}
      className={cn(
        "relative grid size-5 shrink-0 place-items-center overflow-hidden rounded-full bg-background text-[10px] leading-none font-bold text-foreground",
        className,
      )}
    >
      <span className={cn("absolute inset-0 opacity-25", PROJECT_COLOR_CLASSES[member.color])} />
      <span className="relative">{initials(member.name)}</span>
    </span>
  )
}
