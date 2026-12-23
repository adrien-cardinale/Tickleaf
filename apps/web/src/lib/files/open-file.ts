import type { Attachment } from "@tickleaf/core"
import { downloadNewFile, type SavedFile } from "@/lib/download"
import { UNKNOWN_CONTENT_TYPE } from "./attachments"
import { safeFileName } from "./file-name"
import { createImagePreview, type ImagePreview } from "./image-preview"

export type OpenedFile = { kind: "image"; preview: ImagePreview } | ({ kind: "saved" } & SavedFile)

/** Saves to the browser's downloads, to the Download folder on Android, where the path is returned, or through the share sheet on iOS. */
export function saveFile({ name }: Pick<Attachment, "name">, bytes: Uint8Array): Promise<SavedFile> {
  // Some browsers open a download in place, with the rights of the page: no type lets them render it.
  const blob = new Blob([bytes as Uint8Array<ArrayBuffer>], { type: UNKNOWN_CONTENT_TYPE })
  return downloadNewFile(blob, safeFileName(name))
}

/** Gives an image to show inside the app, or saves any other file. */
export async function openFile(attachment: Pick<Attachment, "name">, bytes: Uint8Array): Promise<OpenedFile> {
  const preview = createImagePreview(bytes)
  if (preview) return { kind: "image", preview }
  return { kind: "saved", ...(await saveFile(attachment, bytes)) }
}
