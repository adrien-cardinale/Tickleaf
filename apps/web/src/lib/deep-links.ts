import { getCurrent, onOpenUrl } from "@tauri-apps/plugin-deep-link"
import { useSyncExternalStore } from "react"
import { isTauri } from "@/lib/runtime"

/** `link` pairs a device (see crypto/device-link.ts), `join` invites to a shared space. */
export type DeepLinkKind = "link" | "join"
export type DeepLink = {
  kind: DeepLinkKind
  url: string
  /** Set once someone has agreed to join, under this name. */
  memberName?: string
}

const SCHEME = "tickleaf:"
const LAUNCH_LINK_READ = "tickleaf.launch-link-read"
const PENDING_JOIN = "tickleaf.pending-join"
const JOIN_ADDRESS = /\/join\/?$/

let pending: DeepLink | null = storedJoin()
const listeners = new Set<() => void>()

// Reloading the page must not lose an invitation: its secret is no longer in the address. The tab forgets it at the end.
function storedJoin(): DeepLink | null {
  if (typeof sessionStorage === "undefined") return null
  const url = sessionStorage.getItem(PENDING_JOIN)
  return url === null ? null : { kind: "join", url }
}

function storeJoin(link: DeepLink | null): void {
  if (typeof sessionStorage === "undefined") return
  if (link?.kind === "join") sessionStorage.setItem(PENDING_JOIN, link.url)
  else sessionStorage.removeItem(PENDING_JOIN)
}

function setPending(link: DeepLink | null): void {
  pending = link
  storeJoin(link)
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

/** Another link may have arrived while this one was answered: it stays. */
export function discardDeepLink(url: string | undefined = pending?.url): void {
  if (pending?.url === url) setPending(null)
}

export function openJoinLink(url: string): void {
  setPending({ kind: "join", url: url.trim() })
}

/** The person agreed to this invitation, not to one that arrived since: it is accepted once their account is open. */
export function confirmJoin(url: string, memberName: string): void {
  setPending({ kind: "join", url, memberName })
}

/** Takes the secret of an invitation out of the address bar, so that it is neither shared nor left in the history. */
function receiveWebInvite(): void {
  const { href, pathname, search, hash } = window.location
  if (!JOIN_ADDRESS.test(pathname) || hash.length < 2) return
  window.history.replaceState(window.history.state, "", pathname + search)
  openJoinLink(href)
}

// Switching accounts reloads the page, and the system still returns the link that launched the app.
function isFirstLoad(): boolean {
  if (sessionStorage.getItem(LAUNCH_LINK_READ) !== null) return false
  sessionStorage.setItem(LAUNCH_LINK_READ, "1")
  return true
}

export async function listenForDeepLinks(): Promise<void> {
  if (!isTauri()) {
    receiveWebInvite()
    window.addEventListener("hashchange", receiveWebInvite)
    return
  }
  await onOpenUrl(receiveDeepLinks)
  if (!isFirstLoad() || pending !== null) return
  receiveDeepLinks((await getCurrent()) ?? [])
}
