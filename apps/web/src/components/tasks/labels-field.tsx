import { Link } from "@tanstack/react-router"
import { cleanLabel, hasLabel, labelKey, type Task } from "@tickleaf/core"
import { Plus, Tag } from "lucide-react"
import { type FormEvent, useRef, useState } from "react"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { useWorkspace } from "@/components/workspace-context"
import { useKnownLabels } from "@/hooks/use-known-labels"
import { useTaskActions } from "@/hooks/use-task-actions"
import { labels } from "@/lib/labels"
import { CHIP_CONTENT_CLASS, Chip } from "./chip"

const text = labels.labels
const MAX_SUGGESTIONS = 8

function useSuggestions(task: Task, draft: string): string[] {
  const known = useKnownLabels()
  const typed = labelKey(cleanLabel(draft))
  return known
    .filter(({ name }) => !hasLabel(task, name) && labelKey(name).includes(typed))
    .sort((a, b) => b.open - a.open)
    .slice(0, MAX_SUGGESTIONS)
    .map((label) => label.name)
}

function LabelChip({ name, onRemove }: { name: string; onRemove: () => void }) {
  const { closeTask } = useWorkspace()
  return (
    <Chip removeLabel={text.remove(name)} onRemove={onRemove}>
      <Link
        to="/label/$label"
        params={{ label: name }}
        onClick={closeTask}
        title={text.show(name)}
        className={CHIP_CONTENT_CLASS}
      >
        <Tag aria-hidden="true" />
        <span className="truncate">{name}</span>
      </Link>
    </Chip>
  )
}

function Suggestions({ names, onPick }: { names: readonly string[]; onPick: (name: string) => void }) {
  if (names.length === 0) return null
  return (
    <ul className="flex flex-wrap gap-1.5">
      {names.map((name) => (
        <li key={name} className="max-w-full min-w-0">
          <button
            type="button"
            onClick={() => onPick(name)}
            className="flex max-w-full items-center gap-1 rounded-full border border-dashed border-border-dashed px-2.5 py-1 text-[13px] text-foreground-secondary outline-none hover:bg-app focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:py-2"
          >
            <Plus className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">{name}</span>
          </button>
        </li>
      ))}
    </ul>
  )
}

export function LabelsField({ task }: { task: Task }) {
  const { label } = useTaskActions()
  const [draft, setDraft] = useState("")
  const [suggesting, setSuggesting] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const suggestions = useSuggestions(task, draft)

  const add = (name: string) => {
    if (cleanLabel(name) === "") return
    const known = suggestions.find((candidate) => labelKey(candidate) === labelKey(cleanLabel(name)))
    setDraft("")
    input.current?.focus()
    void label([task.id], known ?? name, true)
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    add(draft)
  }

  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor="task-label-new" className="text-xs text-muted-foreground">
        {text.title}
      </Label>
      {task.labels.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {task.labels.map((name) => (
            <LabelChip key={name} name={name} onRemove={() => void label([task.id], name, false)} />
          ))}
        </ul>
      )}
      <form onSubmit={submit}>
        <Input
          id="task-label-new"
          ref={input}
          value={draft}
          autoComplete="off"
          enterKeyHint="done"
          onFocus={() => setSuggesting(true)}
          onChange={(event) => setDraft(event.target.value)}
          placeholder={text.placeholder}
        />
      </form>
      {suggesting && <Suggestions names={suggestions} onPick={add} />}
    </div>
  )
}
