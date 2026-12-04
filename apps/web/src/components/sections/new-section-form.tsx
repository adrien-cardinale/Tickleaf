import { Plus } from "lucide-react"
import { type FormEvent, type KeyboardEvent, useState } from "react"
import { Input } from "@/components/ui/input"
import { useSectionActions } from "@/hooks/use-section-actions"
import { labels } from "@/lib/labels"

type NewSectionFormProps = {
  projectId: string
}

export function NewSectionForm({ projectId }: NewSectionFormProps) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState("")
  const { create } = useSectionActions()
  const text = labels.views.section

  const close = () => {
    setName("")
    setOpen(false)
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const trimmed = name.trim()
    if (trimmed === "") return
    if (await create(projectId, trimmed)) close()
  }

  const cancelOnEscape = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Escape") return
    event.preventDefault()
    close()
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-2 self-center rounded-full border-[1.5px] border-dashed border-border-dashed px-4 py-2 font-medium text-foreground-secondary outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:py-3"
      >
        <Plus className="size-4" aria-hidden="true" /> {text.add}
      </button>
    )
  }

  return (
    <form onSubmit={submit}>
      <label className="sr-only" htmlFor="new-section-name">
        {text.nameLabel}
      </label>
      <Input
        id="new-section-name"
        autoFocus
        value={name}
        onChange={(event) => setName(event.target.value)}
        onKeyDown={cancelOnEscape}
        onBlur={() => name.trim() === "" && close()}
        placeholder={text.namePlaceholder}
        autoComplete="off"
        className="rounded-full border-border bg-background px-4 dark:bg-background"
      />
    </form>
  )
}
