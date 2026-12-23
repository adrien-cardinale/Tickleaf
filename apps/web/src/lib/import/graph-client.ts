import type { FetchLike } from "@/lib/sync/sync-client"
import { ImportError, throwIfCancelled } from "./import-error"
import { createRequestSlots } from "./request-slots"

/** What Outlook allows for one mailbox and one app. A batch is run four requests at a time on their side. */
const MAX_CONCURRENT_REQUESTS = 4
const MAX_BATCH_SIZE = 20
const REQUEST_TIMEOUT_MS = 60_000
const FILE_TIMEOUT_MS = 600_000
const MAX_ATTEMPTS = 6
const MAX_THROTTLED_ATTEMPTS = 30
const MAX_REFUSED_TOKENS = 3
const FIRST_DELAY_MS = 500
const MAX_DELAY_MS = 30_000
const API_VERSION = /\/(v1\.0|beta)(?=\/|$)/

export type GetAccessToken = (options?: { forceRefresh?: boolean }) => Promise<string>

export type GraphClientOptions = {
  graphUrl: string
  fetch: FetchLike
  getAccessToken: GetAccessToken
  signal?: AbortSignal
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>
  onWait?: (ms: number) => void
}

/** An answer that will not change by asking again, such as 404. */
export class GraphRefusal extends Error {
  constructor(
    readonly status: number,
    readonly path: string,
  ) {
    super(`Graph ${status} ${path}`)
  }

  get isGone(): boolean {
    return this.status === 404 || this.status === 410
  }
}

export type GraphPage = { value?: unknown; "@odata.nextLink"?: unknown }

export type GraphClient = {
  getJson(path: string): Promise<unknown>
  getBytes(path: string): Promise<Uint8Array>
  /** Same answers as getJson, in fewer round trips. Refusals come back as values. */
  getMany(paths: readonly string[], onDone?: (count: number) => void): Promise<(unknown | GraphRefusal)[]>
}

type BatchAnswer = { id?: unknown; status?: unknown; headers?: Record<string, unknown> | null; body?: unknown }

function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timer)
      signal?.removeEventListener("abort", finish)
      resolve()
    }
    const timer = setTimeout(finish, ms)
    signal?.addEventListener("abort", finish)
  })
}

export function retryAfterMs(header: string | null | undefined, now = Date.now()): number | null {
  const text = header?.trim() ?? ""
  if (text === "") return null
  if (/^\d+(\.\d+)?$/.test(text)) return Number(text) * 1000
  const date = Date.parse(text)
  return Number.isNaN(date) ? null : Math.max(0, date - now)
}

function growingDelay(attempt: number): number {
  const delay = Math.min(MAX_DELAY_MS, FIRST_DELAY_MS * 2 ** attempt)
  return delay / 2 + Math.random() * (delay / 2)
}

function isTemporary(status: number): boolean {
  return status === 408 || status === 429 || status >= 500
}

function apiBase(graphUrl: string): string {
  const base = graphUrl.replace(/\/+$/, "")
  return API_VERSION.test(new URL(base).pathname) ? base : `${base}/v1.0`
}

function headerOf(headers: BatchAnswer["headers"], name: string): string | null {
  const entry = Object.entries(headers ?? {}).find(([key]) => key.toLowerCase() === name)
  return entry === undefined ? null : String(entry[1])
}

export function createGraphClient(options: GraphClientOptions): GraphClient {
  const { fetch, getAccessToken, signal, onWait } = options
  const sleep = options.sleep ?? defaultSleep
  const base = apiBase(options.graphUrl)
  const inSlots = createRequestSlots(MAX_CONCURRENT_REQUESTS)
  let token: Promise<string> | null = null
  let pausedUntil = 0
  let supportsBatch = true

  const askToken = (forceRefresh: boolean): Promise<string> => {
    const asked = getAccessToken(forceRefresh ? { forceRefresh } : undefined)
    asked.catch(() => undefined)
    return asked
  }

  /** Several requests can be refused for one expired token: only the first renews it. */
  const renewToken = (refused: Promise<string>): void => {
    if (token === refused) token = askToken(true)
  }

  const readToken = async (current: Promise<string>): Promise<string> => {
    try {
      return await current
    } catch (error) {
      if (token === current) token = null
      if (error instanceof ImportError) throw error
      throwIfCancelled(signal)
      throw new ImportError("unauthorized", { cause: error })
    }
  }

  /** Paths are relative to the API. Links between pages are absolute, and the token must not follow them elsewhere. */
  const urlOf = (path: string): string => {
    if (!/^https?:/i.test(path)) return `${base}${path.startsWith("/") ? "" : "/"}${path}`
    const { origin, pathname, search } = new URL(path)
    if (origin === new URL(base).origin) return path
    const version = API_VERSION.exec(pathname)
    return `${base}${version ? pathname.slice(version.index + version[0].length) : pathname}${search}`
  }

  const pause = async (ms: number): Promise<void> => {
    if (ms <= 0) return
    onWait?.(ms)
    await sleep(ms, signal)
    throwIfCancelled(signal)
  }

  const holdEveryone = (ms: number): void => {
    pausedUntil = Math.max(pausedUntil, Date.now() + ms)
  }

  const requestSignal = (timeoutMs: number): AbortSignal => {
    const timeout = AbortSignal.timeout(timeoutMs)
    // Safari before 17.4 lacks AbortSignal.any: there, cancelling takes effect at the next request.
    return signal && "any" in AbortSignal ? AbortSignal.any([timeout, signal]) : timeout
  }

  const attempt = async <Result>(
    path: string,
    init: RequestInit,
    read: (response: Response) => Promise<Result>,
    timeoutMs: number,
  ): Promise<Result> => {
    let failures = 0
    let throttled = 0
    let refusedTokens = 0
    for (;;) {
      throwIfCancelled(signal)
      token ??= askToken(false)
      const usedToken = token
      const accessToken = await readToken(usedToken)
      let response: Response
      try {
        response = await fetch(urlOf(path), {
          ...init,
          headers: { ...init.headers, Authorization: `Bearer ${accessToken}` },
          signal: requestSignal(timeoutMs),
        })
        if (response.ok) return await read(response)
      } catch (error) {
        throwIfCancelled(signal)
        failures += 1
        if (failures >= MAX_ATTEMPTS) throw new ImportError("network", { cause: error })
        await pause(growingDelay(failures))
        continue
      }
      await response.body?.cancel().catch(() => undefined)
      if (response.status === 401) {
        refusedTokens += 1
        if (refusedTokens > MAX_REFUSED_TOKENS) throw new ImportError("unauthorized")
        renewToken(usedToken)
        continue
      }
      if (!isTemporary(response.status)) throw new GraphRefusal(response.status, path)
      const isThrottled = response.status === 429 || response.status === 503
      if (isThrottled) throttled += 1
      else failures += 1
      const asked = retryAfterMs(response.headers.get("Retry-After"))
      if (isThrottled && asked === null) failures += 1
      if (failures >= MAX_ATTEMPTS || throttled >= MAX_THROTTLED_ATTEMPTS) {
        throw new GraphRefusal(response.status, path)
      }
      const delay = asked ?? growingDelay(failures)
      if (isThrottled) holdEveryone(delay)
      await pause(delay)
    }
  }

  const send = <Result>(
    path: string,
    init: RequestInit,
    read: (response: Response) => Promise<Result>,
    { slots = 1, timeoutMs = REQUEST_TIMEOUT_MS } = {},
  ): Promise<Result> =>
    inSlots(slots, async () => {
      await pause(pausedUntil - Date.now())
      return attempt(path, init, read, timeoutMs)
    })

  const getJson = (path: string): Promise<unknown> =>
    send(path, { method: "GET", headers: { Accept: "application/json" } }, async (response) => response.json())

  const refusalOrThrow = (error: unknown): GraphRefusal => {
    if (error instanceof GraphRefusal) return error
    throw error
  }

  const postBatch = async (paths: readonly string[]): Promise<Map<number, BatchAnswer>> => {
    const requests = paths.map((url, index) => ({ id: String(index), method: "GET", url }))
    const init = {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ requests }),
    }
    const answer = await send("/$batch", init, async (response) => response.json(), { slots: MAX_CONCURRENT_REQUESTS })
    const { responses } = answer as { responses?: BatchAnswer[] }
    return new Map((responses ?? []).map((response) => [Number(response.id), response]))
  }

  /** One round of a batch. What it does not settle goes through plain requests, which know how to wait. */
  const settleBatch = async (paths: readonly string[]): Promise<(unknown | GraphRefusal)[]> => {
    const answers = await postBatch(paths)
    const waits = [...answers.values()].map((answer) =>
      answer.status === 429 ? (retryAfterMs(headerOf(answer.headers, "retry-after")) ?? 0) : 0,
    )
    holdEveryone(Math.max(0, ...waits))
    return Promise.all(
      paths.map(async (path, index) => {
        const { status, body } = answers.get(index) ?? {}
        if (status === 200 && body !== null && typeof body === "object") return body
        const isFinal = typeof status === "number" && status >= 400 && status !== 401 && !isTemporary(status)
        return isFinal ? new GraphRefusal(status, path) : getJson(path).catch(refusalOrThrow)
      }),
    )
  }

  const getChunk = async (paths: readonly string[]): Promise<(unknown | GraphRefusal)[]> => {
    if (supportsBatch && paths.length > 1) {
      try {
        return await settleBatch(paths)
      } catch (error) {
        refusalOrThrow(error)
        supportsBatch = false
      }
    }
    return Promise.all(paths.map((path) => getJson(path).catch(refusalOrThrow)))
  }

  return {
    getJson,
    getBytes: (path) =>
      send(path, { method: "GET" }, async (response) => new Uint8Array(await response.arrayBuffer()), {
        timeoutMs: FILE_TIMEOUT_MS,
      }),
    getMany: async (paths, onDone) => {
      const answers: (unknown | GraphRefusal)[] = []
      for (let start = 0; start < paths.length; start += MAX_BATCH_SIZE) {
        answers.push(...(await getChunk(paths.slice(start, start + MAX_BATCH_SIZE))))
        onDone?.(answers.length)
      }
      return answers
    },
  }
}
