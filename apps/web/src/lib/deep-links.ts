import { getCurrent, onOpenUrl } from "@tauri-apps/plugin-deep-link"
import { useSyncExternalStore } from "react"
import { isTauri } from "@/lib/runtime"

/** `link` pairs a device (see crypto/device-link.ts), `join` invites to a shared space. */
export type DeepLinkKind = "link" | "join"
export type DeepLink = { kind: DeepLinkKind; url: string }

const SCHEME = "tickleaf:"
const LAUNCH_LINK_READ = "tickleaf.launch-link-read"

let pending: DeepLink | null = null
const listeners = new Set<() => void>()

function setPending(link: DeepLink | null): void {
  pending = link
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function isKind(host: string): host is DeepLinkKind {
  return host === "link" || host === "join"
}

export function parseDeepLink(text: string): DeepLink | null {
  if (!URL.canParse(text)) return null
  const url = new URL(text)
  return url.protocol === SCHEME && isKind(url.host) ? { kind: url.host, url: text } : null
}

/** Any web page can open these links: never act on one before the user agrees. */
export function receiveDeepLinks(urls: readonly string[]): void {
  const link = urls.map(parseDeepLink).find((candidate) => candidate !== null)
  if (link) setPending(link)
}

export function pendingDeepLink(kind: DeepLinkKind): DeepLink | null {
  return pending?.kind === kind ? pending : null
}

export function usePendingDeepLink(kind: DeepLinkKind): DeepLink | null {
  return useSyncExternalStore(subscribe, () => pendingDeepLink(kind))
}

export function discardDeepLink(): void {
  setPending(null)
}

// Switching accounts reloads the page, and the system still returns the link that launched the app.
function isFirstLoad(): boolean {
  if (sessionStorage.getItem(LAUNCH_LINK_READ) !== null) return false
  sessionStorage.setItem(LAUNCH_LINK_READ, "1")
  return true
}

export async function listenForDeepLinks(): Promise<void> {
  if (!isTauri()) return
  await onOpenUrl(receiveDeepLinks)
  if (!isFirstLoad() || pending !== null) return
  receiveDeepLinks((await getCurrent()) ?? [])
}
