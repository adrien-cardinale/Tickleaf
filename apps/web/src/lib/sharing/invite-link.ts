import { fromBase64Url, toBase64Url } from "@/lib/crypto/envelope"
import { labels } from "@/lib/labels"
import { parseServerUrl } from "@/lib/sync/server-url"

export const INVITE_SECRET_BYTES = 16

const VERSION = 1
const JOIN_PATH = "/join"
const APP_SCHEME = "tickleaf:"
const APP_HOST = "join"
// Version, then 16 bytes in base64url. Messaging apps may glue the punctuation of the sentence to the link.
const FRAGMENT = /^#(\d+)\.([A-Za-z0-9_-]+)/
const SECRET = /^[A-Za-z0-9_-]{21}[AQgw]$/

export type InviteLink = { serverUrl: string; secret: Uint8Array }

function fragmentOf(secret: Uint8Array): string {
  return `#${VERSION}.${toBase64Url(secret)}`
}

/** The link to send. What follows # stays in the browser: the relay never receives the secret. */
export function formatInviteLink({ serverUrl, secret }: InviteLink): string {
  return `${serverUrl}${JOIN_PATH}${fragmentOf(secret)}`
}

/** The same invitation, for the web page to hand over to the installed app. */
export function formatAppInviteLink({ serverUrl, secret }: InviteLink): string {
  return `${APP_SCHEME}//${APP_HOST}?${new URLSearchParams({ s: serverUrl })}${fragmentOf(secret)}`
}

function invalidLink(): Error {
  return new Error(labels.sharing.errors.invalidInvite)
}

function parseUrl(text: string): URL {
  try {
    return new URL(text.trim())
  } catch {
    throw invalidLink()
  }
}

function serverOf(url: URL): string | null {
  if (url.protocol === APP_SCHEME) {
    return url.host === APP_HOST ? parseServerUrl(url.searchParams.get("s") ?? "") : null
  }
  const path = url.pathname.replace(/\/+$/, "")
  return path.endsWith(JOIN_PATH) ? parseServerUrl(`${url.origin}${path.slice(0, -JOIN_PATH.length)}`) : null
}

export async function parseInviteLink(text: string): Promise<InviteLink> {
  const url = parseUrl(text)
  const serverUrl = serverOf(url)
  const [, version, secret] = FRAGMENT.exec(url.hash) ?? []
  if (serverUrl === null || version === undefined || secret === undefined) throw invalidLink()
  if (Number(version) > VERSION) throw new Error(labels.sharing.errors.newerInvite)
  if (Number(version) !== VERSION || !SECRET.test(secret)) throw invalidLink()
  return { serverUrl, secret: fromBase64Url(secret) }
}
