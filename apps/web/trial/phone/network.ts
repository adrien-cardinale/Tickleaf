import type { PhoneName, RelayAnswer, World } from "../shared/world"
import type { FakeMicrosoft } from "./microsoft"

function toResponse({ status, headers, body }: RelayAnswer): Response {
  return new Response(body.byteLength === 0 ? null : body, { status, headers })
}

/** Every request of the app stays in the page: the relay runs in it, and Microsoft is replaced by sample answers. */
export function connectNetwork(phone: PhoneName, world: World, microsoft: FakeMicrosoft): void {
  const fetchFile = window.fetch.bind(window)
  const answerInPage = async (input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> => {
    const url = new URL(input instanceof Request ? input.url : input, window.location.href)
    const answer = microsoft.answer(url, init)
    if (answer) return answer
    if (url.pathname.startsWith("/api/")) {
      const { method = "GET", headers, body = null, signal = null } = init
      const request = { path: url.pathname + url.search, method, headers: [...new Headers(headers)], body, signal }
      return toResponse(await world.relay(request))
    }
    if (url.origin === window.location.origin) return fetchFile(input, init)
    world.tell(phone, "Rien ne sort de cette page : cette fonction a besoin d’Internet.")
    throw new TypeError("Failed to fetch")
  }
  Object.assign(window, { fetch: answerInPage })
}
