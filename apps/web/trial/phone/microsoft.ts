import { createFakeGraph } from "@/lib/import/fake-graph"
import type { PhoneName } from "../shared/world"
import { accountOf } from "./family"
import { askSampleAccount } from "./sample-sign-in"

const GRAPH = "https://graph.microsoft.com/v1.0"
const SIGN_IN = "https://login.microsoftonline.com"
const SIGN_IN_CHANNEL = "tickleaf-microsoft-signin"
/** Without any delay, the import would be over before one could see it. */
const LATENCY_MS = 90

export type FakeMicrosoft = {
  /** Null when the request is not for Microsoft. */
  answer(url: URL, init: RequestInit): Promise<Response> | null
  isSignIn(url: string): boolean
  openSignIn(url: string): { close(): void }
}

function answerSignIn(state: string, isAccepted: boolean): void {
  const channel = new BroadcastChannel(SIGN_IN_CHANNEL)
  const answer = new URLSearchParams({ state })
  if (isAccepted) answer.set("code", "sample")
  else answer.set("error", "access_denied")
  channel.postMessage(answer.toString())
  channel.close()
}

/** Answers like Microsoft, with an invented account. The import and the sign-in of the app are the real ones. */
export async function createMicrosoft(phone: PhoneName, today: Date): Promise<FakeMicrosoft> {
  const graph = createFakeGraph([await accountOf(phone, today)], { latencyMs: LATENCY_MS })
  const getToken = graph.tokensFor(phone)

  const giveToken = async () =>
    Response.json({ access_token: await getToken(), refresh_token: "sample", expires_in: 3600 })

  const giveTasks = async (url: URL, init: RequestInit) => {
    const response = await graph.fetch(url.href.replace(GRAPH, graph.url), init)
    if (!response.headers.get("Content-Type")?.includes("json")) return response
    const text = await response.text()
    const { status, headers } = response
    return new Response(text.replaceAll(graph.url, GRAPH), { status, headers })
  }

  return {
    answer: (url, init) => {
      if (url.href.startsWith(GRAPH)) return giveTasks(url, init)
      return url.origin === SIGN_IN ? giveToken() : null
    },
    isSignIn: (url) => url.startsWith(SIGN_IN),
    openSignIn: (url) => {
      const state = new URL(url).searchParams.get("state") ?? ""
      return askSampleAccount((isAccepted) => answerSignIn(state, isAccepted))
    },
  }
}
