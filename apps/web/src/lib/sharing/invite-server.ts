import { isLocalAddress } from "@/lib/links/local-address"
import { isTauri } from "@/lib/runtime"

export type ServerTrust = "open" | "ask" | "refused"

/**
 * Whether the server of an invitation may be contacted to say who invites. A link received from anyone must not reach
 * into the network around the person: a public website never needs to, and the app, which many use with a server at
 * home, asks first.
 */
export function trustOfServer(serverUrl: string, ownServerUrl: string | null): ServerTrust {
  if (!isLocalAddress(serverUrl) || serverUrl === ownServerUrl) return "open"
  if (isTauri()) return "ask"
  return isLocalAddress(window.location.origin) ? "open" : "refused"
}
