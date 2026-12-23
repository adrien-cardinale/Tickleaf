import { SignInError } from "./sign-in-error"
import {
  type AuthorityAnswer,
  type AuthorityContext,
  askAuthority,
  readTokens,
  SCOPE,
  type Tokens,
} from "./token-endpoint"

const GRANT_TYPE = "urn:ietf:params:oauth:grant-type:device_code"
const DEFAULT_INTERVAL_S = 5
const DEFAULT_LIFETIME_S = 900
/** What the standard asks to add when the server says "slow_down". */
const SLOW_DOWN_S = 5

/** What the person needs: the code to type, and the page of Microsoft to type it in. */
export type DeviceCode = { userCode: string; verificationUrl: string; expiresAt: Date }

export type DeviceContext = AuthorityContext & {
  onCode: (code: DeviceCode) => void
  sleep?: (ms: number) => Promise<void>
  now?: () => number
}

type Request = DeviceCode & { deviceCode: string; intervalS: number }

function positive(value: unknown, fallback: number): number {
  const count = Number(value)
  return Number.isFinite(count) && count > 0 ? count : fallback
}

function readRequest(answer: AuthorityAnswer, now: number): Request | null {
  const { device_code: deviceCode, user_code: userCode, verification_uri: verificationUrl } = answer
  if (typeof deviceCode !== "string" || typeof userCode !== "string" || typeof verificationUrl !== "string") return null
  const expiresAt = new Date(now + positive(answer.expires_in, DEFAULT_LIFETIME_S) * 1000)
  return { deviceCode, userCode, verificationUrl, expiresAt, intervalS: positive(answer.interval, DEFAULT_INTERVAL_S) }
}

function throwIfStopped({ signal }: DeviceContext): void {
  if (signal?.aborted) throw new SignInError("cancelled")
}

async function requestCode(context: DeviceContext, now: number): Promise<Request> {
  try {
    const request = readRequest(await askAuthority("devicecode", { scope: SCOPE }, context), now)
    if (request) return request
  } catch (error) {
    throwIfStopped(context)
    throw new SignInError("network", { cause: error })
  }
  throw new SignInError("failed")
}

const REFUSALS = { authorization_declined: "declined", access_denied: "declined", expired_token: "expired" } as const

function refusalOf(error: unknown): SignInError {
  const kind = REFUSALS[error as keyof typeof REFUSALS] ?? "failed"
  return new SignInError(kind, { cause: error })
}

/** Sign-in for the apps, which have no address that Microsoft could come back to. */
export async function signInWithDeviceCode(context: DeviceContext): Promise<Tokens> {
  const now = context.now ?? Date.now
  const sleep = context.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
  throwIfStopped(context)
  const { deviceCode, intervalS, ...code } = await requestCode(context, now())
  context.onCode(code)
  let waitS = intervalS
  while (now() < code.expiresAt.getTime()) {
    await sleep(waitS * 1000)
    throwIfStopped(context)
    // A phone cuts the connection of the app while its browser is in front: only an answer can end the wait.
    const answer = await askAuthority("token", { grant_type: GRANT_TYPE, device_code: deviceCode }, context).catch(
      () => null,
    )
    throwIfStopped(context)
    const tokens = answer && readTokens(answer)
    if (tokens) return tokens
    if (answer?.error === "slow_down") waitS += SLOW_DOWN_S
    else if (answer && answer.error !== "authorization_pending" && !String(answer.error).startsWith("http_5")) {
      throw refusalOf(answer.error)
    }
  }
  throw new SignInError("expired")
}
