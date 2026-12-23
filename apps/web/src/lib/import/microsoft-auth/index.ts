import { isTauri, runtimeFetch } from "@/lib/runtime"
import { type DeviceCode, signInWithDeviceCode } from "./device-sign-in"
import { defaultRedirectUri, signInWithPopup } from "./popup-sign-in"
import { createMicrosoftSession, type MicrosoftSession } from "./session"
import { SignInError } from "./sign-in-error"

export type { DeviceCode } from "./device-sign-in"
export type { MicrosoftSession } from "./session"
export { SignInError, type SignInErrorKind } from "./sign-in-error"

export type SignInOptions = {
  /** In the apps: shows the code, and a button that opens the page with openExternalUrl. Never called on the web. */
  onDeviceCode: (code: DeviceCode) => void
  signal?: AbortSignal
}

function clientId(): string {
  return import.meta.env.VITE_MICROSOFT_CLIENT_ID?.trim() ?? ""
}

export function canSignInWithMicrosoft(): boolean {
  return clientId() !== ""
}

/** Asks for read access to the To Do lists of a personal account. On the web, call it right in a click. */
export async function signInWithMicrosoft({ onDeviceCode, signal }: SignInOptions): Promise<MicrosoftSession> {
  if (!canSignInWithMicrosoft()) throw new SignInError("notConfigured")
  const context = { clientId: clientId(), fetch: runtimeFetch, signal }
  const tokens = isTauri()
    ? await signInWithDeviceCode({ ...context, onCode: onDeviceCode })
    : await signInWithPopup({ ...context, redirectUri: defaultRedirectUri() })
  // The import has its own signal: the one of the sign-in must not end the session.
  return createMicrosoftSession(tokens, { clientId: context.clientId, fetch: runtimeFetch })
}
