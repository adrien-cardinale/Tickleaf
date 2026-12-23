import type { TaskLink } from "@tickleaf/core"

const WEB_PROTOCOLS = ["http:", "https:"]

const APP_PROTOCOLS = [
  "mailto:",
  "tel:",
  "message:",
  "ms-outlook:",
  "msteams:",
  "onenote:",
  "obsidian:",
  "notion:",
  "slack:",
  "things:",
  "evernote:",
]

const SAFE_PROTOCOLS: ReadonlySet<string> = new Set([...WEB_PROTOCOLS, ...APP_PROTOCOLS])

function parsedUrl(text: string): URL | null {
  try {
    return new URL(text)
  } catch {
    return null
  }
}

/** The address as the browser reads it, or null when opening it could run code or start an unknown app. */
export function safeUrl(text: string): string | null {
  const url = parsedUrl(text.trim())
  return url !== null && SAFE_PROTOCOLS.has(url.protocol) ? url.href : null
}

export function isWebUrl(url: string): boolean {
  return WEB_PROTOCOLS.includes(parsedUrl(url)?.protocol ?? "")
}

const HAS_SCHEME = /^[a-z][a-z\d+.-]*:/i
const LOOKS_LIKE_HOST = /^[^\s/.]+(\.[^\s/.]+)+(\/|$)/

/** A link from what the person typed or pasted; "site.ch/page" gets https. */
export function linkFromText(text: string): TaskLink | null {
  const typed = text.trim()
  const url = safeUrl(!HAS_SCHEME.test(typed) && LOOKS_LIKE_HOST.test(typed) ? `https://${typed}` : typed)
  return url === null ? null : { url, title: "", app: "" }
}

export function linkTitle({ title, url }: TaskLink): string {
  if (title.trim() !== "") return title.trim()
  const parsed = parsedUrl(url)
  if (parsed === null || !WEB_PROTOCOLS.includes(parsed.protocol)) return url
  return parsed.hostname.replace(/^www\./, "")
}
