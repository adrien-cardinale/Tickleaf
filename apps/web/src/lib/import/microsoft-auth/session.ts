import type { GetAccessToken } from "../graph-client"
import { ImportError } from "../import-error"
import { type AuthorityContext, askAuthority, readTokens, SCOPE, type Tokens } from "./token-endpoint"

const EXPIRY_MARGIN_MS = 60_000
const REFRESH_ATTEMPTS = 4
const RETRY_DELAY_MS = 1000

export type SessionContext = AuthorityContext & { now?: () => number; sleep?: (ms: number) => Promise<void> }

/** Access to one Microsoft account, for as long as this object lives: the tokens are never written anywhere. */
export type MicrosoftSession = { getAccessToken: GetAccessToken }

export function createMicrosoftSession(first: Tokens, context: SessionContext): MicrosoftSession {
  const now = context.now ?? Date.now
  const sleep = context.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
  let tokens = first
  let expiresAt = now() + first.lifetimeMs
  let renewal: Promise<string> | null = null

  const askNewTokens = async (refreshToken: string) => {
    const fields = { grant_type: "refresh_token", refresh_token: refreshToken, scope: SCOPE }
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await askAuthority("token", fields, context)
      } catch (error) {
        if (context.signal?.aborted) throw new ImportError("cancelled")
        if (attempt >= REFRESH_ATTEMPTS) throw new ImportError("network", { cause: error })
        await sleep(RETRY_DELAY_MS * 2 ** attempt)
      }
    }
  }

  const renew = async (): Promise<string> => {
    if (tokens.refreshToken === null) throw new ImportError("unauthorized")
    const answer = await askNewTokens(tokens.refreshToken)
    const renewed = readTokens(answer)
    if (!renewed) throw new ImportError("unauthorized", { cause: answer.error })
    tokens = { ...renewed, refreshToken: renewed.refreshToken ?? tokens.refreshToken }
    expiresAt = now() + renewed.lifetimeMs
    return tokens.accessToken
  }

  return {
    getAccessToken: async ({ forceRefresh = false } = {}) => {
      if (!forceRefresh && now() < expiresAt - EXPIRY_MARGIN_MS) return tokens.accessToken
      renewal ??= renew().finally(() => {
        renewal = null
      })
      return renewal
    },
  }
}
