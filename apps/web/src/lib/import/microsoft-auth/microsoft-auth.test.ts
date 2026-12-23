import { describe, expect, test } from "bun:test"
import { type DeviceCode, signInWithDeviceCode } from "./device-sign-in"
import { createPkcePair } from "./pkce"
import { signInWithPopup } from "./popup-sign-in"
import { createMicrosoftSession } from "./session"

const REDIRECT_URI = "https://app.example/microsoft-signin.html"
const TOKENS = { access_token: "accès", refresh_token: "reprise", expires_in: 3600 }

function authority(answers: (Record<string, unknown> | Error)[]) {
  const requests: { url: string; fields: Record<string, string> }[] = []
  const fetch = async (url: string, init: RequestInit) => {
    requests.push({ url, fields: Object.fromEntries(new URLSearchParams(String(init.body))) })
    const answer = answers.shift() ?? { error: "inattendu" }
    if (answer instanceof Error) throw answer
    return Response.json(answer, { status: "error" in answer ? 400 : 200 })
  }
  return { fetch, requests }
}

test("calcule le défi PKCE de la norme", () => {
  const pair = createPkcePair("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")
  expect(pair.challenge).toBe("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM")
})

describe("fenêtre de connexion", () => {
  function windowThatAnswers(answer: (state: string) => Record<string, string>[]) {
    const opened: URL[] = []
    const openWindow = (address: string) => {
      const url = new URL(address)
      opened.push(url)
      const channel = new BroadcastChannel("tickleaf-microsoft-signin")
      for (const fields of answer(url.searchParams.get("state") ?? "")) {
        channel.postMessage(new URLSearchParams(fields).toString())
      }
      setTimeout(() => channel.close(), 50)
      return { close: () => {} }
    }
    return { opened, openWindow }
  }

  test("échange le code contre des jetons, en lecture seule", async () => {
    const { fetch, requests } = authority([TOKENS])
    const { opened, openWindow } = windowThatAnswers((state) => [
      { state: "un autre onglet", code: "faux" },
      { state, code: "bon" },
    ])
    const tokens = await signInWithPopup({ clientId: "app", fetch, redirectUri: REDIRECT_URI, openWindow })
    expect(tokens).toEqual({ accessToken: "accès", refreshToken: "reprise", lifetimeMs: 3_600_000 })
    const asked = Object.fromEntries(opened[0]?.searchParams ?? [])
    expect(asked).toMatchObject({ client_id: "app", response_type: "code", redirect_uri: REDIRECT_URI })
    expect(asked.scope).toBe("https://graph.microsoft.com/Tasks.Read offline_access")
    expect(requests[0]?.fields).toMatchObject({ code: "bon", grant_type: "authorization_code" })
    expect(createPkcePair(requests[0]?.fields.code_verifier).challenge).toBe(asked.code_challenge ?? "")
  })

  test("distingue le refus, la fenêtre bloquée et l'annulation", async () => {
    const context = { clientId: "app", redirectUri: REDIRECT_URI, fetch: authority([]).fetch }
    const { openWindow } = windowThatAnswers((state) => [{ state, error: "access_denied" }])
    await expect(signInWithPopup({ ...context, openWindow })).rejects.toMatchObject({ kind: "declined" })
    await expect(signInWithPopup({ ...context, openWindow: () => null })).rejects.toMatchObject({
      kind: "popupBlocked",
    })
    const controller = new AbortController()
    const silent = () => ({ close: () => {} })
    const waiting = signInWithPopup({ ...context, openWindow: silent, signal: controller.signal })
    controller.abort()
    await expect(waiting).rejects.toMatchObject({ kind: "cancelled" })
  })
})

describe("code à recopier", () => {
  const CODE = {
    device_code: "secret",
    user_code: "ABCD",
    verification_uri: "https://www.microsoft.com/link",
    expires_in: 900,
    interval: 5,
  }

  function signIn(answers: (Record<string, unknown> | Error)[]) {
    const { fetch, requests } = authority(answers)
    const waits: number[] = []
    const codes: DeviceCode[] = []
    let time = 0
    const tokens = signInWithDeviceCode({
      clientId: "app",
      fetch,
      onCode: (code) => codes.push(code),
      now: () => time,
      sleep: async (ms) => {
        waits.push(ms)
        time += ms
      },
    })
    return { tokens, requests, waits, codes }
  }

  test("attend que la personne ait fini, malgré une coupure", async () => {
    const pending = { error: "authorization_pending" }
    const run = signIn([CODE, pending, new TypeError("coupure"), { error: "slow_down" }, pending, TOKENS])
    expect(await run.tokens).toMatchObject({ accessToken: "accès" })
    expect(run.codes).toMatchObject([{ userCode: "ABCD", verificationUrl: "https://www.microsoft.com/link" }])
    expect(JSON.stringify(run.codes)).not.toContain("secret")
    expect(run.waits).toEqual([5000, 5000, 5000, 10_000, 10_000])
  })

  test("s'arrête sur un refus ou un code expiré", async () => {
    await expect(signIn([CODE, { error: "authorization_declined" }]).tokens).rejects.toMatchObject({ kind: "declined" })
    await expect(signIn([CODE, { error: "expired_token" }]).tokens).rejects.toMatchObject({ kind: "expired" })
    const forgotten = signIn([CODE, ...Array.from({ length: 500 }, () => ({ error: "authorization_pending" }))])
    await expect(forgotten.tokens).rejects.toMatchObject({ kind: "expired" })
    await expect(signIn([new TypeError("coupure")]).tokens).rejects.toMatchObject({ kind: "network" })
  })
})

describe("session", () => {
  const FIRST = { accessToken: "un", refreshToken: "r1", lifetimeMs: 3_600_000 }
  const sleep = async () => {}

  test("renouvelle le jeton une seule fois, et garde le dernier jeton de reprise", async () => {
    let time = 0
    const { fetch, requests } = authority([
      { access_token: "deux", refresh_token: "r2", expires_in: 3600 },
      { access_token: "trois", expires_in: 3600 },
    ])
    const session = createMicrosoftSession(FIRST, { clientId: "app", fetch, now: () => time, sleep })
    expect(await session.getAccessToken()).toBe("un")
    time = 3_590_000
    expect(await Promise.all([session.getAccessToken(), session.getAccessToken()])).toEqual(["deux", "deux"])
    expect(await session.getAccessToken({ forceRefresh: true })).toBe("trois")
    expect(requests.map(({ fields }) => fields.refresh_token)).toEqual(["r1", "r2"])
  })

  test("distingue une panne du réseau d'un accès retiré", async () => {
    const cut = Array.from({ length: 4 }, () => new TypeError("coupure"))
    const session = createMicrosoftSession(FIRST, {
      clientId: "app",
      fetch: authority([...cut, { error: "invalid_grant" }]).fetch,
      sleep,
    })
    await expect(session.getAccessToken({ forceRefresh: true })).rejects.toMatchObject({ kind: "network" })
    await expect(session.getAccessToken({ forceRefresh: true })).rejects.toMatchObject({ kind: "unauthorized" })
  })
})
