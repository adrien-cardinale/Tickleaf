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

const HIDDEN_CHARACTERS = /[\p{Cf}\p{Default_Ignorable_Code_Point}]/gu
const BIDI_OVERRIDES = /[\u202d\u202e]/
const WRITTEN_SCHEME = /[a-z][a-z\d+.-]*:\/\//gi
const BETWEEN_WORDS = /[\s,;:|"'’“”«»()[\]{}<>]+/
const END_OF_HOST = /[/?#\\∕⁄]/
const DOMAIN = /^([\p{L}\p{M}\p{N}_-]+\.)+(\p{L}[\p{L}\p{M}\p{N}-]+)\.?$/u
const FILE_EXTENSIONS =
  /\.(7z|avi|bmp|csv|docx?|dwg|eml|epub|gif|heic|html?|ics|jpe?g|js|json|key|m4a|md|mov|mp[34]|msg|numbers|od[pst]|pages|pdf|png|pptx?|rtf|svg|txt|wav|webp|xlsx?|xml|zip)$/i
const LONGEST_HOST = 32

function hostname(text: string): string {
  return (parsedUrl(`https://${text}`)?.hostname ?? text).replace(/^www\.|\.$/g, "")
}

/** The hosts that a word of a title seems to lead to: "https://bank.com@elsewhere.com" is read as the bank. */
function claimedHosts(word: string): string[] {
  const written = word.startsWith("//")
  const [authority = ""] = (written ? word.slice(2) : word).split(END_OF_HOST)
  const parts = authority.split("@")
  const claimed = written ? parts : parts.slice(-1).filter((host) => DOMAIN.test(host) && !FILE_EXTENSIONS.test(host))
  return claimed.filter((host) => host !== "").map(hostname)
}

function isSameSite(claimed: string, host: string): boolean {
  return claimed === host || claimed.endsWith(`.${host}`) || host.endsWith(`.${claimed}`)
}

function targetHost(url: string): string | null {
  const parsed = parsedUrl(url)
  if (parsed === null) return null
  if (parsed.protocol === "mailto:") return hostname(parsed.pathname.split("@").at(-1) ?? "")
  return WEB_PROTOCOLS.includes(parsed.protocol) ? hostname(parsed.host) : null
}

/** Where a link really leads, when its title or its app reads like another address: people trust what they read. */
export function disguisedHost({ title, app, url }: TaskLink): string | null {
  const host = targetHost(url)
  if (host === null || host === "") return null
  const shown = `${title} ${app}`
  const words = shown
    .normalize("NFKC")
    .replace(HIDDEN_CHARACTERS, "")
    .replaceAll("。", ".")
    .replace(WRITTEN_SCHEME, " //")
    .split(BETWEEN_WORDS)
  const isDisguised = words.flatMap(claimedHosts).some((claimed) => !isSameSite(claimed, host))
  if (!isDisguised && !BIDI_OVERRIDES.test(shown)) return null
  return host.length > LONGEST_HOST ? `…${host.slice(-LONGEST_HOST)}` : host
}
