type Waiter = { count: number; start: () => void }

export type RequestSlots = <Result>(count: number, task: () => Promise<Result>) => Promise<Result>

/** Lets work run while it needs no more than `total` slots together, in the order it came. */
export function createRequestSlots(total: number): RequestSlots {
  const waiting: Waiter[] = []
  let free = total

  const startWaiting = () => {
    while (waiting[0] && waiting[0].count <= free) {
      const next = waiting.shift()
      if (!next) return
      free -= next.count
      next.start()
    }
  }

  return async (count, task) => {
    await new Promise<void>((start) => {
      waiting.push({ count, start })
      startWaiting()
    })
    try {
      return await task()
    } finally {
      free += count
      startWaiting()
    }
  }
}
