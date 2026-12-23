const MAX_WAITERS = 20_000
const MAX_WAITERS_PER_LOG = 200

export type LogWaiters = {
  /** Null when the relay holds too many requests already: the caller answers at once. */
  wait(userId: string, delayMs: number, signal: AbortSignal): Promise<void> | null
  wake(userId: string): void
  close(): void
  count(): number
}

export type LogWaitersOptions = { maxWaiters?: number; maxWaitersPerLog?: number }

/** Requests held until their log grows. An idle one costs a timer and a map entry, no query. */
export function createLogWaiters({
  maxWaiters = MAX_WAITERS,
  maxWaitersPerLog = MAX_WAITERS_PER_LOG,
}: LogWaitersOptions = {}): LogWaiters {
  const byLog = new Map<string, Set<() => void>>()
  let total = 0
  let closed = false

  function release(userId: string, resume: () => void): void {
    const waiting = byLog.get(userId)
    if (!waiting?.delete(resume)) return
    total -= 1
    if (waiting.size === 0) byLog.delete(userId)
  }

  function wake(userId: string): void {
    for (const resume of [...(byLog.get(userId) ?? [])]) resume()
  }

  return {
    count: () => total,
    wait(userId, delayMs, signal) {
      const waiting = byLog.get(userId) ?? new Set()
      if (closed || signal.aborted || total >= maxWaiters || waiting.size >= maxWaitersPerLog) return null
      return new Promise((resolve) => {
        const resume = () => {
          clearTimeout(timer)
          signal.removeEventListener("abort", resume)
          release(userId, resume)
          resolve()
        }
        const timer = setTimeout(resume, delayMs)
        signal.addEventListener("abort", resume, { once: true })
        byLog.set(userId, waiting.add(resume))
        total += 1
      })
    },
    wake,
    close() {
      closed = true
      for (const userId of [...byLog.keys()]) wake(userId)
    },
  }
}
