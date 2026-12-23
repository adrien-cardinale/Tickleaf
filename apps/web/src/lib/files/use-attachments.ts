import { useQuery, useQueryClient } from "@tanstack/react-query"
import type { Attachment } from "@tickleaf/core"
import { useCallback, useEffect, useState } from "react"
import { attachmentsQuery, runDb, runLocalWrite, settleLocalWrite } from "@/lib/queries"
import { addAttachment, removeAttachment, restoreAttachment } from "./attachments"
import { loadAttachment } from "./file-download"
import { FileError, MAX_FILE_BYTES } from "./file-error"
import { fileContext } from "./file-sync-store"
import { canPreview, createImagePreview, type ImagePreview } from "./image-preview"
import { type OpenedFile, openFile, saveFile } from "./open-file"

export function useAttachments(taskId: string) {
  const select = useCallback((all: Attachment[]) => all.filter((file) => file.taskId === taskId), [taskId])
  return useQuery({ ...attachmentsQuery, select })
}

/** Every action rejects with an error whose message can be shown as is. */
export function useAttachmentActions() {
  const queryClient = useQueryClient()
  return {
    add: async (taskId: string, file: File): Promise<Attachment> => {
      if (file.size > MAX_FILE_BYTES) throw new FileError("too-large")
      const bytes = new Uint8Array(await file.arrayBuffer())
      try {
        const content = { name: file.name, contentType: file.type, bytes }
        return await addAttachment(runDb, fileContext().files, taskId, content)
      } finally {
        await settleLocalWrite(queryClient)
      }
    },
    remove: (id: string) => runLocalWrite(queryClient, (db) => removeAttachment(db, id)),
    restore: (id: string) => runLocalWrite(queryClient, (db) => restoreAttachment(db, id)),
    open: async (attachment: Attachment): Promise<OpenedFile> =>
      openFile(attachment, await loadAttachment(fileContext(), attachment)),
    save: async (attachment: Attachment) => saveFile(attachment, await loadAttachment(fileContext(), attachment)),
  }
}

// Larger images are only downloaded when the person opens them.
const MAX_PREVIEW_BYTES = 10 * 1024 * 1024

export type PreviewState = { status: "none" | "loading" | "failed" | "ready"; url: string | null }

/** An address for <img>, released with the component. "none" for files that are not images, and for large ones. */
export function useImagePreview(attachment: Attachment): PreviewState {
  const { id, sha256, size, spaceId, contentType } = attachment
  const [preview, setPreview] = useState<PreviewState>({ status: "none", url: null })

  useEffect(() => {
    if (!canPreview({ contentType }) || size > MAX_PREVIEW_BYTES) {
      setPreview({ status: "none", url: null })
      return
    }
    const controller = new AbortController()
    let shown: ImagePreview | null = null
    setPreview({ status: "loading", url: null })
    loadAttachment(fileContext(), { id, sha256, size, spaceId }, { signal: controller.signal })
      .then((bytes) => {
        if (controller.signal.aborted) return
        shown = createImagePreview(bytes)
        setPreview(shown ? { status: "ready", url: shown.url } : { status: "none", url: null })
      })
      .catch(() => {
        if (!controller.signal.aborted) setPreview({ status: "failed", url: null })
      })
    return () => {
      controller.abort()
      shown?.release()
    }
  }, [id, sha256, size, spaceId, contentType])

  return preview
}
