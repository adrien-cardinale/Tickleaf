import type { ReactNode } from "react"
import { cn } from "@/lib/utils"

export function Kbd({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <kbd
      className={cn(
        "inline-block rounded-[6px] border border-border-tree px-1.5 font-mono text-xs text-muted-foreground",
        className,
      )}
    >
      {children}
    </kbd>
  )
}
