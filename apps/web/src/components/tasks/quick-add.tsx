import { type FormEvent, type KeyboardEvent, useState } from "react"
import { Button } from "@/components/ui/button"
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
      className="flex flex-wrap gap-1.5 pl-4 text-xs text-foreground-secondary"
    >
      {labels.quickAdd.hintTokens.map((token) => (
        <li key={token} className="rounded-full bg-app px-2.5 py-0.5">
          {token}
        </li>
      ))}
    </ul>
  )
}

export function QuickAdd({ context, placeholder }: QuickAddProps) {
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
        className="flex items-center gap-2.5 rounded-full border-[1.5px] border-primary bg-background p-1.5 pl-5 focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2 focus-within:ring-offset-background"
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
          className="min-w-0 flex-1 bg-transparent text-base text-foreground outline-none placeholder:text-muted-foreground md:text-[15px]"
        />
        <span aria-hidden="true" className="shrink-0">
          <kbd className="rounded-md border border-border-tree px-2 py-0.5 font-sans text-xs text-muted-foreground">
            /
          </kbd>
        </span>
        <Button type="submit" className="h-10 rounded-full px-5 font-semibold pointer-coarse:h-11">
          {labels.quickAdd.submit}
        </Button>
      </form>
      <QuickAddHint />
    </div>
  )
}
