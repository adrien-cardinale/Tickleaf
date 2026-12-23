import { useQueryClient } from "@tanstack/react-query"
import type { Attachment, Task } from "@tickleaf/core"
import { Download, FileText, Image, LoaderCircle, Plus, X } from "lucide-react"
import { type ChangeEvent, useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { downloadBlob } from "@/lib/download"
import { displayBlob, fileDisplay, fileSize, fileTypeName } from "@/lib/file-display"
import { labels } from "@/lib/labels"
import { settleLocalWrite, useAttachments } from "@/lib/queries"
import { isTauri } from "@/lib/runtime"
import { type TaskFiles, taskFiles } from "@/lib/task-files"

const text = labels.files

type Preview = { name: string; url: string }

function describe(error: unknown): { description: string } {
  return { description: error instanceof Error ? error.message : String(error) }
}

async function readContent(files: TaskFiles, attachment: Attachment): Promise<Uint8Array | null> {
  try {
    const bytes = await files.read(attachment)
    if (bytes === null) toast.info(text.missing)
    return bytes
  } catch (error) {
    toast.error(text.openFailed, describe(error))
    return null
  }
}

async function saveFile(attachment: Attachment, bytes: Uint8Array): Promise<void> {
  try {
    const saved = await downloadBlob(new Blob([new Uint8Array(bytes)]), attachment.name)
    if (saved.path !== null) toast.success(text.saved, { description: saved.path })
  } catch (error) {
    toast.error(text.openFailed, describe(error))
  }
}

const TAB_URL_LIFETIME_MS = 60_000

function openInTab(attachment: Attachment, bytes: Uint8Array): boolean {
  if (isTauri()) return false
  const url = URL.createObjectURL(displayBlob(attachment, bytes))
  setTimeout(() => URL.revokeObjectURL(url), TAB_URL_LIFETIME_MS)
  return window.open(url, "_blank") !== null
}

function PreviewDialog({ preview, onClose }: { preview: Preview | null; onClose: () => void }) {
  useEffect(() => {
    if (preview !== null) return () => URL.revokeObjectURL(preview.url)
  }, [preview])
  return (
    <Dialog open={preview !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader className="pr-8 text-left">
          <DialogTitle className="leading-snug [overflow-wrap:anywhere]">{preview?.name}</DialogTitle>
          <DialogDescription className="sr-only">{text.previewDescription}</DialogDescription>
        </DialogHeader>
        {preview && (
          <img
            src={preview.url}
            alt={preview.name}
            className="mx-auto max-h-[70dvh] max-w-full rounded-lg object-contain"
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

type RemoveDialogProps = { attachment: Attachment | null; onClose: () => void; onConfirm: (file: Attachment) => void }

function RemoveDialog({ attachment, onClose, onConfirm }: RemoveDialogProps) {
  return (
    <AlertDialog open={attachment !== null} onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="[overflow-wrap:anywhere]">
            {text.removeTitle(attachment?.name ?? "")}
          </AlertDialogTitle>
          <AlertDialogDescription>{text.removeDescription}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{text.cancel}</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={() => attachment && onConfirm(attachment)}>
            {text.confirmRemove}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

type FileItemProps = {
  attachment: Attachment
  available: boolean
  onOpen: () => void
  onSave: () => void
  onRemove: () => void
}

function FileItem({ attachment, available, onOpen, onSave, onRemove }: FileItemProps) {
  const { name, size } = attachment
  const Icon = fileDisplay(attachment) === "image" ? Image : FileText
  return (
    <li className="flex min-w-0 items-center gap-0.5 rounded-2xl bg-app pr-1">
      <button
        type="button"
        onClick={onOpen}
        disabled={!available}
        aria-label={text.open(name)}
        className="flex min-w-0 flex-1 items-center gap-2.5 rounded-2xl px-3 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span className="min-w-0">
          <span className="block truncate text-[13px] font-medium">{name}</span>
          <span className="block text-xs text-muted-foreground">
            {text.detail(fileTypeName(attachment), fileSize(size))}
          </span>
        </span>
      </button>
      {available && (
        <>
          <Button variant="ghost" size="icon-sm" title={text.save(name)} aria-label={text.save(name)} onClick={onSave}>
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
        </>
      )}
    </li>
  )
}

function AddFileButton({ onAdd }: { onAdd: (files: File[]) => Promise<void> }) {
  const input = useRef<HTMLInputElement>(null)
  const [adding, setAdding] = useState(false)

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
        title={adding ? text.adding : text.add}
        aria-label={adding ? text.adding : text.add}
        onClick={() => input.current?.click()}
      >
        {adding ? <LoaderCircle className="animate-spin" /> : <Plus />}
      </Button>
    </>
  )
}

export function FilesField({ task }: { task: Task }) {
  const files = taskFiles()
  const queryClient = useQueryClient()
  const { data: attachments = [] } = useAttachments(task.id)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [removing, setRemoving] = useState<Attachment | null>(null)
  if (files === null && attachments.length === 0) return null

  const change = async (work: Promise<unknown>, failure: string) => {
    try {
      await work
    } catch (error) {
      toast.error(failure, describe(error))
    }
    await settleLocalWrite(queryClient)
  }

  const add = async (chosen: File[]) => {
    for (const file of chosen) {
      const content = async () =>
        files?.add(task.id, {
          name: file.name,
          contentType: file.type,
          bytes: new Uint8Array(await file.arrayBuffer()),
        })
      await change(content(), text.failed(file.name))
    }
  }

  const open = async (attachment: Attachment) => {
    const bytes = files && (await readContent(files, attachment))
    if (!bytes) return
    const display = fileDisplay(attachment)
    if (display === "image") {
      setPreview({ name: attachment.name, url: URL.createObjectURL(displayBlob(attachment, bytes)) })
      return
    }
    if (display === "none" || !openInTab(attachment, bytes)) await saveFile(attachment, bytes)
  }

  const save = async (attachment: Attachment) => {
    const bytes = files && (await readContent(files, attachment))
    if (bytes) await saveFile(attachment, bytes)
  }

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex min-h-8 items-center justify-between">
        <Label asChild className="text-xs text-muted-foreground">
          <span>{text.title}</span>
        </Label>
        {files !== null && <AddFileButton onAdd={add} />}
      </div>
      {attachments.length > 0 && (
        <ul className="flex flex-col gap-1.5">
          {attachments.map((attachment) => (
            <FileItem
              key={attachment.id}
              attachment={attachment}
              available={files !== null}
              onOpen={() => void open(attachment)}
              onSave={() => void save(attachment)}
              onRemove={() => setRemoving(attachment)}
            />
          ))}
        </ul>
      )}
      <PreviewDialog preview={preview} onClose={() => setPreview(null)} />
      <RemoveDialog
        attachment={removing}
        onClose={() => setRemoving(null)}
        onConfirm={(attachment) => {
          setRemoving(null)
          if (files !== null) void change(files.remove(attachment), text.removeFailed(attachment.name))
        }}
      />
    </div>
  )
}
