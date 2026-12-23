import type { FetchLike } from "@/lib/sync/sync-client"

/** Personal accounts only: To Do of a work account goes through its organization. */
const AUTHORITY = "https://login.microsoftonline.com/consumers/oauth2/v2.0"
export const AUTHORIZE_URL = `${AUTHORITY}/authorize`
/** offline_access gives the refresh token that a long import needs. Nothing here lets Tickleaf write. */
export const SCOPE = "https://graph.microsoft.com/Tasks.Read offline_access"

export type AuthorityContext = { clientId: string; fetch: FetchLike; signal?: AbortSignal }

export type AuthorityAnswer = Record<string, unknown>

export type Tokens = { accessToken: string; refreshToken: string | null; lifetimeMs: number }

const DEFAULT_LIFETIME_S = 3600

/** Refusals of Microsoft come back as { error }. Only a network failure throws. */
export async function askAuthority(
  endpoint: "token" | "devicecode",
  fields: Readonly<Record<string, string>>,
  { clientId, fetch, signal }: AuthorityContext,
): Promise<AuthorityAnswer> {
  const response = await fetch(`${AUTHORITY}/${endpoint}`, {
    method: "POST",
    // Refused by Microsoft on device codes, and added by the Tauri plugin unless it is given empty.
    // Browsers ignore this and always send their own.
    headers: { "Content-Type": "application/x-www-form-urlencoded", Origin: "" },
    body: new URLSearchParams({ client_id: clientId, ...fields }).toString(),
    signal,
  })
  const answer: unknown = await response.json().catch(() => null)
  if (typeof answer === "object" && answer !== null) return { ...answer }
  return { error: `http_${response.status}` }
}

export function readTokens(answer: AuthorityAnswer): Tokens | null {
  if (typeof answer.access_token !== "string") return null
  const lifetime = Number(answer.expires_in)
  return {
    accessToken: answer.access_token,
    refreshToken: typeof answer.refresh_token === "string" ? answer.refresh_token : null,
    lifetimeMs: (Number.isFinite(lifetime) && lifetime > 0 ? lifetime : DEFAULT_LIFETIME_S) * 1000,
  }
}
