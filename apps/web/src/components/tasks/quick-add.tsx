import { Plus } from "lucide-react"
import { type FormEvent, type KeyboardEvent, useState } from "react"
import { Kbd } from "@/components/kbd"
import { Button } from "@/components/ui/button"
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet"
import { useWorkspace } from "@/components/workspace-context"
import { useIsMobile } from "@/hooks/use-mobile"
import { type QuickAddContext, useTaskActions } from "@/hooks/use-task-actions"
import { useToday } from "@/hooks/use-today"
import { labels } from "@/lib/labels"
import { QUICK_ADD_INPUT_ID } from "@/lib/shortcuts"

type QuickAddProps = {
  context: QuickAddContext
  placeholder: string
}

function QuickAddHint() {
  return (
    <ul
      aria-label={labels.quickAdd.hintLabel}
      className="flex flex-wrap gap-1.5 ps-4 text-xs text-foreground-secondary"
    >
      {labels.quickAdd.hintTokens.map((token) => (
        <li key={token} className="rounded-full bg-app px-2.5 py-0.5">
          <bdi>{token}</bdi>
        </li>
      ))}
    </ul>
  )
}

function QuickAddForm({ context, placeholder }: QuickAddProps) {
  const [value, setValue] = useState("")
  const today = useToday()
  const { add } = useTaskActions()

  const blurOnEscape = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Escape") return
    event.preventDefault()
    event.currentTarget.blur()
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (value.trim() === "") return
    if (await add(value, context, today)) setValue("")
  }

  return (
    <div className="flex flex-col gap-2.5">
      <form
        onSubmit={submit}
        className="flex items-center gap-2.5 rounded-full border-[1.5px] border-primary bg-background p-1.5 ps-5 focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2 focus-within:ring-offset-background"
      >
        <label className="sr-only" htmlFor={QUICK_ADD_INPUT_ID}>
          {labels.quickAdd.label}
        </label>
        <input
          id={QUICK_ADD_INPUT_ID}
          value={value}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={blurOnEscape}
          placeholder={placeholder}
          aria-keyshortcuts="/"
          autoComplete="off"
          enterKeyHint="done"
          className="min-w-0 flex-1 text-ellipsis bg-transparent text-base text-foreground outline-none placeholder:text-muted-foreground md:text-[15px]"
        />
        <span aria-hidden="true" className="shrink-0">
          <Kbd className="px-2 py-0.5 font-sans">/</Kbd>
        </span>
        <Button type="submit" className="h-10 rounded-full px-5 font-semibold pointer-coarse:h-11">
          {labels.quickAdd.submit}
        </Button>
      </form>
      <QuickAddHint />
    </div>
  )
}

function useFabHidden(): boolean {
  const { selectedTaskId, selectedIds } = useWorkspace()
  return selectedTaskId !== null || selectedIds.size > 0
}

function QuickAddSheet(props: QuickAddProps) {
  const hidden = useFabHidden()
  return (
    <Sheet>
      {!hidden && (
        <SheetTrigger
          aria-label={labels.quickAdd.label}
          className="fixed end-[calc(1rem+env(safe-area-inset-right))] rtl:end-[calc(1rem+env(safe-area-inset-left))] bottom-[calc(var(--tab-bar-height)+1rem)] z-30 grid size-14 place-items-center rounded-full bg-brand text-on-brand shadow-fab outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
        >
          <Plus className="size-[22px]" strokeWidth={2.2} aria-hidden="true" />
        </SheetTrigger>
      )}
      <SheetContent
        side="bottom"
        showCloseButton={false}
        aria-describedby={undefined}
        className="gap-0 px-4 pt-5 pb-[calc(1rem+env(safe-area-inset-bottom))]"
      >
        <SheetTitle className="sr-only">{labels.quickAdd.label}</SheetTitle>
        <QuickAddForm {...props} />
      </SheetContent>
    </Sheet>
  )
}

export function QuickAdd(props: QuickAddProps) {
  const isMobile = useIsMobile()
  return isMobile ? <QuickAddSheet {...props} /> : <QuickAddForm {...props} />
}
