import type { Attachment } from "@tickleaf/core"
import { activeLanguage, LOCALE_TAGS } from "@/lib/i18n/locale"
import { labels } from "@/lib/labels"

const UNITS = ["kilobyte", "megabyte", "gigabyte"] as const
const UNNAMED_TYPES = ["", "application/octet-stream"]
const EXTENSION = /\.([\p{L}\d]{1,5})$/u

/** Rounded up to one kilobyte: a count of bytes says nothing useful. */
export function fileSize(bytes: number): string {
  let value = bytes === 0 ? 0 : Math.max(1, bytes / 1000)
  let unit = 0
  while (value >= 1000 && unit < UNITS.length - 1) {
    value /= 1000
    unit += 1
  }
  return new Intl.NumberFormat(LOCALE_TAGS[activeLanguage], {
    style: "unit",
    unit: UNITS[unit],
    unitDisplay: "short",
    maximumFractionDigits: value < 10 ? 1 : 0,
  }).format(value)
}

export function fileTypeName({ name, contentType }: Pick<Attachment, "name" | "contentType">): string {
  const extension = EXTENSION.exec(name)?.[1]
  if (extension !== undefined) return extension.toUpperCase()
  return UNNAMED_TYPES.includes(contentType) ? labels.files.fallbackType : contentType
}
