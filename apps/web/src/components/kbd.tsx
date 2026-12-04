import type { ReactNode } from "react"

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-block rounded-[6px] border border-border-tree px-1.5 font-mono text-xs text-muted-foreground">
      {children}
    </kbd>
  )
}
