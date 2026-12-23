const PREVIEWABLE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp", "image/avif", "image/bmp"]

type Signature = { type: string; offset: number; text: string }

const SIGNATURES: Signature[] = [
  { type: "image/png", offset: 0, text: "\x89PNG\r\n\x1a\n" },
  { type: "image/jpeg", offset: 0, text: "\xff\xd8\xff" },
  { type: "image/gif", offset: 0, text: "GIF87a" },
  { type: "image/gif", offset: 0, text: "GIF89a" },
  { type: "image/webp", offset: 8, text: "WEBP" },
  { type: "image/avif", offset: 4, text: "ftypavif" },
  { type: "image/bmp", offset: 0, text: "BM" },
]

export type ImagePreview = { url: string; release(): void }

/** Whether it is worth loading the file to show it. The content decides in the end. */
export function canPreview({ contentType }: { contentType: string }): boolean {
  return PREVIEWABLE_TYPES.includes(contentType)
}

/** The type read in the content itself: the one written on the row comes from another person. */
export function imageTypeOf(bytes: Uint8Array): string | null {
  const matches = ({ offset, text }: Signature) =>
    [...text].every((character, index) => bytes[offset + index] === character.charCodeAt(0))
  return SIGNATURES.find(matches)?.type ?? null
}

/** Null for everything but common bitmap images: SVG and HTML can run scripts with the rights of the page. */
export function createImagePreview(bytes: Uint8Array): ImagePreview | null {
  const type = imageTypeOf(bytes)
  if (type === null) return null
  const url = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type }))
  return { url, release: () => URL.revokeObjectURL(url) }
}
