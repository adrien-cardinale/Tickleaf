import type { Attachment, Task } from "@tickleaf/core"
import { Download, FileText, LoaderCircle, Plus, X } from "lucide-react"
import { type ChangeEvent, useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { fileSize, fileTypeName } from "@/lib/file-display"
import { useFileSyncState } from "@/lib/files/file-sync-store"
import type { ImagePreview } from "@/lib/files/image-preview"
import { useAttachmentActions, useAttachments, useImagePreview } from "@/lib/files/use-attachments"
import { labels } from "@/lib/labels"

const text = labels.files

type OpenedImage = { name: string; image: ImagePreview }

function describe(error: unknown): { description: string } {
  return { description: error instanceof Error ? error.message : labels.boot.unexpected }
}

function confirmSaved(path: string | null): void {
  if (path !== null) toast.success(text.saved, { description: path })
}

function ImageDialog({ opened, onClose }: { opened: OpenedImage | null; onClose: () => void }) {
  useEffect(() => {
    if (opened !== null) return () => opened.image.release()
  }, [opened])
  return (
    <Dialog open={opened !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader className="pe-8 text-start">
          <DialogTitle className="leading-snug [overflow-wrap:anywhere]">
            <bdi>{opened?.name}</bdi>
          </DialogTitle>
          <DialogDescription className="sr-only">{text.previewDescription}</DialogDescription>
        </DialogHeader>
        {opened && (
          <img
            src={opened.image.url}
            alt={opened.name}
            className="mx-auto max-h-[70dvh] max-w-full rounded-lg object-contain"
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

function FileThumbnail({ attachment, busy }: { attachment: Attachment; busy: boolean }) {
  const { url } = useImagePreview(attachment)
  if (busy) return <LoaderCircle className="size-4 animate-spin text-muted-foreground" aria-hidden="true" />
  if (url !== null) return <img src={url} alt="" className="size-9 rounded-lg object-cover" />
  return <FileText className="size-4 text-muted-foreground" aria-hidden="true" />
}

function useFileStatus(id: string): string | null {
  const { report } = useFileSyncState()
  if (report?.missing.includes(id)) return text.missing
  return report?.waiting.includes(id) ? text.waiting : null
}

type FileItemProps = {
  attachment: Attachment
  busy: boolean
  onOpen: () => void
  onSave: () => void
  onRemove: () => void
}

function FileItem({ attachment, busy, onOpen, onSave, onRemove }: FileItemProps) {
  const { id, name, size } = attachment
  const status = useFileStatus(id)
  return (
    <li className="flex min-w-0 items-center gap-0.5 rounded-2xl bg-app pe-1">
      <button
        type="button"
        onClick={onOpen}
        disabled={busy}
        className="flex min-w-0 flex-1 items-center gap-2 rounded-2xl py-1.5 pe-1 ps-2 text-start outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="grid size-9 shrink-0 place-items-center">
          <FileThumbnail attachment={attachment} busy={busy} />
        </span>
        <span className="min-w-0">
          <span className="sr-only">{text.open(name)}</span>
          <span className="block truncate text-[13px] font-medium" title={name} aria-hidden="true">
            <bdi>{name}</bdi>
          </span>
          <span className="block truncate text-xs text-muted-foreground">
            {text.detail(fileTypeName(attachment), fileSize(size))}
            {status !== null && ` · ${status}`}
          </span>
        </span>
      </button>
      <Button
        variant="ghost"
        size="icon-sm"
        disabled={busy}
        title={text.save(name)}
        aria-label={text.save(name)}
        onClick={onSave}
      >
        <Download />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        title={text.remove(name)}
        aria-label={text.remove(name)}
        onClick={onRemove}
      >
        <X />
      </Button>
    </li>
  )
}

function AddFileButton({ onAdd }: { onAdd: (files: File[]) => Promise<void> }) {
  const input = useRef<HTMLInputElement>(null)
  const [adding, setAdding] = useState(false)
  const label = adding ? text.adding : text.add

  const pick = async (event: ChangeEvent<HTMLInputElement>) => {
    const chosen = [...(event.target.files ?? [])]
    event.target.value = ""
    if (chosen.length === 0) return
    setAdding(true)
    await onAdd(chosen)
    setAdding(false)
  }

  return (
    <>
      <input ref={input} type="file" multiple hidden onChange={(event) => void pick(event)} />
      <Button
        variant="ghost"
        size="icon-sm"
        disabled={adding}
        title={label}
        aria-label={label}
        onClick={() => input.current?.click()}
      >
        {adding ? <LoaderCircle className="animate-spin" /> : <Plus />}
      </Button>
    </>
  )
}

/** Why the files of this task do not reach the other devices, when the server refuses them. */
function SyncProblem({ spaceId }: { spaceId: string | null }) {
  const { report } = useFileSyncState()
  const message = report?.logs.find((log) => log.spaceId === spaceId)?.message ?? null
  if (message === null) return null
  return <p className="text-xs text-muted-foreground">{message}</p>
}

export function FilesField({ task }: { task: Task }) {
  const actions = useAttachmentActions()
  const { data: attachments = [] } = useAttachments(task.id)
  const [opened, setOpened] = useState<OpenedImage | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)

  const add = async (chosen: File[]) => {
    for (const file of chosen) {
      await actions.add(task.id, file).catch((error: unknown) => toast.error(text.failed(file.name), describe(error)))
    }
  }

  const transfer = async (attachment: Attachment, work: () => Promise<void>, failure: string) => {
    setBusyId(attachment.id)
    await work().catch((error: unknown) => toast.error(failure, describe(error)))
    setBusyId(null)
  }

  const open = async (attachment: Attachment) => {
    const result = await actions.open(attachment)
    if (result.kind === "image") setOpened({ name: attachment.name, image: result.preview })
    else confirmSaved(result.path)
  }

  const save = async (attachment: Attachment) => confirmSaved((await actions.save(attachment)).path)

  const undoRemoval = ({ id }: Attachment) =>
    void actions.restore(id).catch((error: unknown) => toast.error(labels.toast.failed, describe(error)))

  const remove = async (attachment: Attachment) => {
    try {
      await actions.remove(attachment.id)
      toast(text.removed, { action: { label: labels.toast.undo, onClick: () => undoRemoval(attachment) } })
    } catch (error) {
      toast.error(text.removeFailed(attachment.name), describe(error))
    }
  }

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex min-h-8 items-center justify-between">
        <Label asChild className="text-xs text-muted-foreground">
          <span>{text.title}</span>
        </Label>
        <AddFileButton onAdd={add} />
      </div>
      {attachments.length > 0 && (
        <>
          <ul className="flex flex-col gap-1.5">
            {attachments.map((attachment) => (
              <FileItem
                key={attachment.id}
                attachment={attachment}
                busy={busyId === attachment.id}
                onOpen={() => void transfer(attachment, () => open(attachment), text.openFailed)}
                onSave={() => void transfer(attachment, () => save(attachment), text.saveFailed)}
                onRemove={() => void remove(attachment)}
              />
            ))}
          </ul>
          <SyncProblem spaceId={task.spaceId} />
        </>
      )}
      <ImageDialog opened={opened} onClose={() => setOpened(null)} />
    </div>
  )
}
