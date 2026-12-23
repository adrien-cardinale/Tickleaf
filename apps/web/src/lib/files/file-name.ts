import { labels } from "@/lib/labels"

const MAX_NAME_LENGTH = 120
// Path separators, characters Windows refuses, control characters, and those that reverse the reading direction:
// they make "annexe‮fdp.exe" look like a PDF.
const FORBIDDEN = /[\\/:*?"<>|\p{Cc}\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu
const WINDOWS_DEVICE = /^(con|prn|aux|nul|com\d|lpt\d)(?=\.|$)/i

function splitName(name: string): { stem: string; extension: string } {
  const dot = name.lastIndexOf(".")
  return dot > 0 ? { stem: name.slice(0, dot), extension: name.slice(dot) } : { stem: name, extension: "" }
}

function shortened(name: string): string {
  if (name.length <= MAX_NAME_LENGTH) return name
  const { stem, extension } = splitName(name)
  const suffix = extension.slice(0, MAX_NAME_LENGTH / 2)
  return stem.slice(0, MAX_NAME_LENGTH - suffix.length) + suffix
}

/** The name comes from another person: it must neither choose a folder nor hide what the file is. */
export function safeFileName(name: string): string {
  const cleaned = name
    .replace(FORBIDDEN, "_")
    .replace(/^[.\s]+|[.\s]+$/g, "")
    .replace(WINDOWS_DEVICE, "_$1")
  return shortened(cleaned) || labels.files.unnamed
}

export function numberedName(name: string, attempt: number): string {
  const { stem, extension } = splitName(name)
  return attempt === 0 ? name : `${stem} (${attempt})${extension}`
}
