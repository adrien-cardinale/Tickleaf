import type { Task, TaskLink } from "@tickleaf/core"
import { ExternalLink, Link2Off, Plus } from "lucide-react"
import { type FormEvent, type MouseEvent, useId, useState } from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { useTaskActions } from "@/hooks/use-task-actions"
import { labels } from "@/lib/labels"
import { disguisedHost, isWebUrl, linkFromText, linkTitle, safeUrl } from "@/lib/links/safe-link"
import { isTauri } from "@/lib/runtime"
import { openExternalUrl } from "@/lib/updates/update-service"
import { cn } from "@/lib/utils"
import { CHIP_CONTENT_CLASS, Chip } from "./chip"

const text = labels.links

function openInApp(event: MouseEvent, url: string): void {
  if (!isTauri()) return
  event.preventDefault()
  openExternalUrl(url).catch(() => toast.error(text.openFailed))
}

function LinkChip({ link, onRemove }: { link: TaskLink; onRemove: () => void }) {
  const title = linkTitle(link)
  const url = safeUrl(link.url)
  const host = disguisedHost(link)
  return (
    <Chip removeLabel={text.remove(title)} onRemove={onRemove}>
      {url === null ? (
        <span title={text.blocked(link.url)} className={cn(CHIP_CONTENT_CLASS, "text-muted-foreground")}>
          <Link2Off aria-hidden="true" />
          <bdi className="truncate line-through">{title}</bdi>
        </span>
      ) : (
        <a
          href={url}
          target={isWebUrl(url) ? "_blank" : undefined}
          rel="noopener noreferrer"
          title={url}
          aria-label={text.open(host === null ? title : `${title} (${host})`)}
          onClick={(event) => openInApp(event, url)}
          className={cn(CHIP_CONTENT_CLASS, "hover:underline")}
        >
          <ExternalLink aria-hidden="true" />
          <bdi className="truncate">{title}</bdi>
          {host !== null && <bdi className="shrink-0 font-normal text-muted-foreground">{host}</bdi>}
          {link.app !== "" && <span className="shrink-0 font-normal text-muted-foreground">{link.app}</span>}
        </a>
      )}
    </Chip>
  )
}

function NewLinkForm({ onAdd, onLeave }: { onAdd: (link: TaskLink) => void; onLeave: () => void }) {
  const [draft, setDraft] = useState("")
  const [invalid, setInvalid] = useState(false)
  const errorId = useId()

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const link = linkFromText(draft)
    setInvalid(link === null)
    if (link === null) return
    setDraft("")
    onAdd(link)
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-1.5">
      <Input
        id="task-link-new"
        value={draft}
        autoFocus
        inputMode="url"
        autoComplete="off"
        autoCapitalize="none"
        enterKeyHint="done"
        aria-label={text.add}
        aria-invalid={invalid}
        aria-describedby={invalid ? errorId : undefined}
        placeholder={text.placeholder}
        onChange={(event) => {
          setDraft(event.target.value)
          setInvalid(false)
        }}
        onBlur={() => draft.trim() === "" && onLeave()}
      />
      {invalid && (
        <p id={errorId} className="text-xs text-destructive">
          {text.invalid}
        </p>
      )}
    </form>
  )
}

export function LinksField({ task }: { task: Task }) {
  const { update } = useTaskActions()
  const [adding, setAdding] = useState(false)
  const setLinks = (links: TaskLink[]) => void update(task.id, { links })

  const add = (link: TaskLink) => {
    setAdding(false)
    if (!task.links.some((other) => other.url === link.url)) setLinks([...task.links, link])
  }

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex min-h-8 items-center justify-between">
        <Label asChild className="text-xs text-muted-foreground">
          <span>{text.title}</span>
        </Label>
        <Button
          variant="ghost"
          size="icon-sm"
          title={text.add}
          aria-label={text.add}
          aria-expanded={adding}
          onClick={() => setAdding(!adding)}
        >
          <Plus />
        </Button>
      </div>
      {task.links.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {task.links.map((link, index) => (
            <LinkChip
              // biome-ignore lint/suspicious/noArrayIndexKey: une tâche importée peut porter deux fois le même lien
              key={`${index}:${link.url}`}
              link={link}
              onRemove={() => setLinks(task.links.filter((_, other) => other !== index))}
            />
          ))}
        </ul>
      )}
      {adding && <NewLinkForm onAdd={add} onLeave={() => setAdding(false)} />}
    </div>
  )
}
