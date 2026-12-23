import type { LogNews } from "./sync-client"
import type { LogScope } from "./sync-tables"

export type LiveSyncTimings = {
  /** How long the relay holds a request, when each log has its own. */
  holdSeconds: number
  /** The same when logs take turns: short, so that each one is read every few seconds. */
  sharedHoldSeconds: number
  /** Pause before asking again a relay that does not hold requests. */
  pollMs: number
  firstRetryMs: number
  longestRetryMs: number
  idleMs: number
}

export type LiveSyncOptions = {
  logs(): Promise<LogScope[]>
  listen(scope: LogScope, waitSeconds: number, signal: AbortSignal): Promise<LogNews>
  /** False when the synchronization failed. */
  synchronize(scope: LogScope): Promise<boolean>
  timings?: Partial<LiveSyncTimings>
}

export type LiveSync = {
  start(): void
  stop(): void
  /** This device just wrote to the log: a relay that did not hold it, because it did not exist yet, may hold it now. */
  wrote(scope: LogScope): void
}

type LogState = { servedAt: number; resumeAt: number; wroteAt: number; failures: number }

// A browser opens six connections per HTTP/1.1 relay: two of them stay free for the rest.
const MAX_HELD_REQUESTS = 4

const DEFAULT_TIMINGS: LiveSyncTimings = {
  holdSeconds: 25,
  sharedHoldSeconds: 5,
  pollMs: 15_000,
  firstRetryMs: 5_000,
  longestRetryMs: 5 * 60_000,
  idleMs: 2_000,
}

function sleep(delayMs: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve()
  return new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timer)
      signal.removeEventListener("abort", finish)
      resolve()
    }
    const timer = setTimeout(finish, delayMs)
    signal.addEventListener("abort", finish, { once: true })
  })
}

/** Keeps a request open on each log and synchronizes the ones that move, until stopped. */
export function createLiveSync({ logs, listen, synchronize, timings: chosen }: LiveSyncOptions): LiveSync {
  const timings = { ...DEFAULT_TIMINGS, ...chosen }
  let controller: AbortController | null = null
  let states = new Map<LogScope, LogState>()

  function stateOf(scope: LogScope): LogState {
    const state = states.get(scope) ?? { servedAt: 0, resumeAt: 0, wroteAt: 0, failures: 0 }
    states.set(scope, state)
    return state
  }

  function createWorkers(signal: AbortSignal): void {
    const busy = new Set<LogScope>()

    async function takeNext(): Promise<{ scope: LogScope; waitSeconds: number } | null> {
      const all = await logs().catch(() => [])
      const now = Date.now()
      const [scope] = all
        .filter((candidate) => !busy.has(candidate) && stateOf(candidate).resumeAt <= now)
        .sort((left, right) => stateOf(left).servedAt - stateOf(right).servedAt)
      if (scope === undefined) return null
      busy.add(scope)
      stateOf(scope).servedAt = now
      return { scope, waitSeconds: all.length > MAX_HELD_REQUESTS ? timings.sharedHoldSeconds : timings.holdSeconds }
    }

    function postpone(state: LogState): void {
      const delay = Math.min(timings.firstRetryMs * 2 ** state.failures, timings.longestRetryMs)
      state.failures += 1
      state.resumeAt = Date.now() + delay
    }

    async function follow(scope: LogScope, waitSeconds: number): Promise<void> {
      const state = stateOf(scope)
      const startedAt = Date.now()
      try {
        const news = await listen(scope, waitSeconds, signal)
        if (signal.aborted) return
        if (news === "changed" && !(await synchronize(scope))) return postpone(state)
        state.failures = 0
        // An empty answer that comes early was not held: asking again at once would flood the relay.
        const answeredEarly = Date.now() - startedAt < waitSeconds * 500
        const isUnheld = news === "unheld" || (news === "quiet" && answeredEarly)
        if (isUnheld && state.wroteAt < startedAt) state.resumeAt = Date.now() + timings.pollMs
      } catch {
        postpone(state)
      }
    }

    async function work(): Promise<void> {
      while (!signal.aborted) {
        const next = await takeNext()
        if (!next) await sleep(timings.idleMs, signal)
        else await follow(next.scope, next.waitSeconds).finally(() => busy.delete(next.scope))
      }
    }

    for (let index = 0; index < MAX_HELD_REQUESTS; index += 1) void work()
  }

  return {
    start() {
      if (controller) return
      controller = new AbortController()
      states = new Map()
      createWorkers(controller.signal)
    },
    stop() {
      controller?.abort()
      controller = null
    },
    wrote(scope) {
      const state = stateOf(scope)
      state.wroteAt = Date.now()
      if (state.failures === 0) state.resumeAt = 0
    },
  }
}
