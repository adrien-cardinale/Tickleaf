import type { Attachment } from "@tickleaf/core"
import { activeLanguage, LOCALE_TAGS } from "@/lib/i18n/locale"
import { labels } from "@/lib/labels"

export type FileDisplay = "image" | "document" | "none"

type FileType = Pick<Attachment, "contentType">

const IMAGE_TYPES: ReadonlySet<string> = new Set([
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "image/avif",
  "image/bmp",
  "image/svg+xml",
])

const UNITS = ["byte", "kilobyte", "megabyte", "gigabyte"] as const

function mimeType({ contentType }: FileType): string {
  return contentType.split(";")[0]?.trim().toLowerCase() ?? ""
}

/**
 * How the app may show a file. A blob page runs with the rights of the app: HTML and SVG can hold scripts, so an
 * SVG only opens as an image, text only as plain text, and every other type is saved instead.
 */
export function fileDisplay(file: FileType): FileDisplay {
  const type = mimeType(file)
  if (IMAGE_TYPES.has(type)) return "image"
  return type === "application/pdf" || type === "text/plain" ? "document" : "none"
}

export function displayBlob(file: FileType, bytes: Uint8Array): Blob {
  return new Blob([new Uint8Array(bytes)], { type: fileDisplay(file) === "none" ? "" : mimeType(file) })
}

export function fileSize(bytes: number): string {
  let value = bytes
  let unit = 0
  while (value >= 1000 && unit < UNITS.length - 1) {
    value /= 1000
    unit += 1
  }
  const format = new Intl.NumberFormat(LOCALE_TAGS[activeLanguage], {
    style: "unit",
    unit: UNITS[unit],
    unitDisplay: unit === 0 ? "narrow" : "short",
    maximumFractionDigits: value < 10 ? 1 : 0,
  })
  return format.format(value)
}

const EXTENSION = /\.([\p{L}\d]{1,5})$/u

export function fileTypeName({ name, contentType }: Pick<Attachment, "name" | "contentType">): string {
  const extension = EXTENSION.exec(name)?.[1]
  if (extension !== undefined) return extension.toUpperCase()
  const type = mimeType({ contentType })
  return type === "" || type === "application/octet-stream" ? labels.files.fallbackType : type
}
