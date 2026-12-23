import { createPkcePair, randomText } from "./pkce"
import { SignInError } from "./sign-in-error"
import { AUTHORIZE_URL, type AuthorityContext, askAuthority, readTokens, SCOPE, type Tokens } from "./token-endpoint"

export const SIGN_IN_PAGE = "microsoft-signin.html"
const CHANNEL_NAME = "tickleaf-microsoft-signin"
const WINDOW_FEATURES = "popup,width=520,height=680"
const SIGN_IN_TIMEOUT_MS = 10 * 60 * 1000

export type PopupContext = AuthorityContext & {
  redirectUri: string
  openWindow?: (url: string) => { close(): void } | null
}

export function defaultRedirectUri(): string {
  return new URL(`${import.meta.env.BASE_URL}${SIGN_IN_PAGE}`, window.location.origin).toString()
}

function authorizeUrl(clientId: string, redirectUri: string, state: string, challenge: string): string {
  const fields = {
    client_id: clientId,
    response_type: "code",
    response_mode: "fragment",
    redirect_uri: redirectUri,
    scope: SCOPE,
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
    // Each member of a family can import their own account from the same browser.
    prompt: "select_account",
  }
  return `${AUTHORIZE_URL}?${new URLSearchParams(fields)}`
}

/** The answer carrying our state. Another one belongs to another tab, or was forged. */
function waitForAnswer(channel: BroadcastChannel, state: string, signal?: AbortSignal): Promise<URLSearchParams> {
  return new Promise((resolve, reject) => {
    const cancel = () => settle(() => reject(new SignInError("cancelled")))
    const timer = setTimeout(() => settle(() => reject(new SignInError("expired"))), SIGN_IN_TIMEOUT_MS)
    const settle = (finish: () => void) => {
      clearTimeout(timer)
      signal?.removeEventListener("abort", cancel)
      finish()
    }
    channel.onmessage = ({ data }: MessageEvent<unknown>) => {
      const answer = new URLSearchParams(typeof data === "string" ? data : "")
      if (answer.get("state") === state) settle(() => resolve(answer))
    }
    if (signal?.aborted) cancel()
    else signal?.addEventListener("abort", cancel)
  })
}

function readCode(answer: URLSearchParams): string {
  const code = answer.get("code")
  if (code) return code
  const error = answer.get("error") ?? ""
  throw new SignInError(error === "access_denied" ? "declined" : "failed", { cause: error })
}

/** Authorization code with PKCE, in a window. To be called right in a click, or the browser blocks the window. */
export async function signInWithPopup(context: PopupContext): Promise<Tokens> {
  const { clientId, redirectUri, signal } = context
  const state = randomText()
  const { verifier, challenge } = createPkcePair()
  const openWindow = context.openWindow ?? ((url: string) => window.open(url, "_blank", WINDOW_FEATURES))
  const channel = new BroadcastChannel(CHANNEL_NAME)
  try {
    const answer = waitForAnswer(channel, state, signal)
    answer.catch(() => undefined)
    const popup = openWindow(authorizeUrl(clientId, redirectUri, state, challenge))
    if (!popup) throw new SignInError("popupBlocked")
    const code = readCode(await answer.finally(() => popup.close()))
    const tokens = await exchangeCode(code, verifier, context)
    if (!tokens) throw new SignInError("failed")
    return tokens
  } finally {
    channel.close()
  }
}

async function exchangeCode(code: string, verifier: string, context: PopupContext): Promise<Tokens | null> {
  const fields = {
    grant_type: "authorization_code",
    code,
    redirect_uri: context.redirectUri,
    code_verifier: verifier,
    scope: SCOPE,
  }
  try {
    return readTokens(await askAuthority("token", fields, context))
  } catch (error) {
    throw new SignInError(context.signal?.aborted ? "cancelled" : "network", { cause: error })
  }
}
