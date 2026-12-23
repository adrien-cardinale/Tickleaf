import { X } from "lucide-react"
import type { ReactNode } from "react"
import { cn } from "@/lib/utils"

type ChipProps = {
  children: ReactNode
  removeLabel: string
  onRemove: () => void
  className?: string
}

export const CHIP_CONTENT_CLASS =
  "flex min-w-0 items-center gap-1.5 rounded-full py-1 ps-3 text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:py-2 [&_svg]:size-3.5 [&_svg]:shrink-0 [&_svg]:text-muted-foreground"

/** A value of the task with a button that takes it off. */
export function Chip({ children, removeLabel, onRemove, className }: ChipProps) {
  return (
    <li className={cn("flex max-w-full min-w-0 items-center rounded-full bg-app text-[13px] font-medium", className)}>
      {children}
      <button
        type="button"
        onClick={onRemove}
        title={removeLabel}
        aria-label={removeLabel}
        className="grid size-7 shrink-0 place-items-center rounded-full text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:size-9"
      >
        <X className="size-3.5" aria-hidden="true" />
      </button>
    </li>
  )
}
