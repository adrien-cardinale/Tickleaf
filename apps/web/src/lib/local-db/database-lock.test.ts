import { describe, expect, test } from "bun:test"
import {
  acquireDatabaseLock,
  type DatabaseLock,
  holdChannelLock,
  holdWebLock,
  isDatabaseBlocked,
} from "./database-lock"

const TIMINGS = { answerDelayMs: 30, retryDelayMs: 10 }
const SETTLE_MS = 150

type FakeLocks = Pick<LockManager, "request"> & { fail(error: Error): void }

function fakeLocks(): FakeLocks {
  let tail: Promise<unknown> = Promise.resolve()
  let fail: (error: Error) => void = () => undefined
  const request = (_name: string, callback: () => Promise<unknown>) => {
    const failure = new Promise<never>((_, reject) => {
      fail = reject
    })
    const result = tail.then(callback)
    tail = result
    return Promise.race([result, failure])
  }
  return { request: request as LockManager["request"], fail: (error) => fail(error) }
}

function observed(pending: Promise<DatabaseLock>): { lock: DatabaseLock | null } {
  const outcome: { lock: DatabaseLock | null } = { lock: null }
  void pending.then((lock) => {
    outcome.lock = lock
  })
  return outcome
}

const ignoreLoss = () => undefined

describe("holdWebLock", () => {
  test("gives the lock to the second page once the first releases it", async () => {
    const locks = fakeLocks()
    const first = await holdWebLock(locks, "database", ignoreLoss)
    const second = observed(holdWebLock(locks, "database", ignoreLoss))
    await Bun.sleep(10)
    expect(second.lock).toBeNull()
    first.release()
    await Bun.sleep(10)
    expect(second.lock).not.toBeNull()
  })

  test("rejects when the request fails before the lock is granted", async () => {
    let losses = 0
    const locks = { request: (() => Promise.reject(new Error("refused"))) as LockManager["request"] }
    await expect(
      holdWebLock(locks, "database", () => {
        losses += 1
      }),
    ).rejects.toThrow("refused")
    expect(losses).toBe(0)
  })

  test("reports a lock lost after it was granted", async () => {
    let losses = 0
    const locks = fakeLocks()
    await holdWebLock(locks, "database", () => {
      losses += 1
    })
    locks.fail(new Error("stolen"))
    await Bun.sleep(10)
    expect(losses).toBe(1)
  })
})

describe("holdChannelLock", () => {
  test("refuses a second page until the first releases the lock", async () => {
    const name = crypto.randomUUID()
    const first = await holdChannelLock(name, ignoreLoss, TIMINGS)
    const second = observed(holdChannelLock(name, ignoreLoss, TIMINGS))
    await Bun.sleep(SETTLE_MS)
    expect(second.lock).toBeNull()
    first.release()
    await Bun.sleep(SETTLE_MS)
    expect(second.lock).not.toBeNull()
    second.lock?.release()
  })

  test("elects a single page when two ask at the same time", async () => {
    const name = crypto.randomUUID()
    const pages = [1, 2].map(() => observed(holdChannelLock(name, ignoreLoss, TIMINGS)))
    await Bun.sleep(SETTLE_MS)
    expect(pages.filter((page) => page.lock !== null)).toHaveLength(1)
    for (const page of pages) page.lock?.release()
    await Bun.sleep(SETTLE_MS)
    for (const page of pages) page.lock?.release()
  })

  test("tells the holder when another page took the lock", async () => {
    const name = crypto.randomUUID()
    let losses = 0
    await holdChannelLock(
      name,
      () => {
        losses += 1
      },
      TIMINGS,
    )
    const intruder = new BroadcastChannel(name)
    intruder.postMessage({ kind: "acquired", from: "intruder" })
    await Bun.sleep(SETTLE_MS)
    intruder.close()
    expect(losses).toBe(1)
  })
})

describe("acquireDatabaseLock", () => {
  const granted: DatabaseLock = { release: () => undefined }

  test("opens without the blocked screen when the lock comes quickly", async () => {
    let reloads = 0
    const lock = await acquireDatabaseLock("account", {
      onLost: ignoreLoss,
      reload: () => {
        reloads += 1
      },
      hold: () => Bun.sleep(5).then(() => granted),
      graceMs: 50,
    })
    await Bun.sleep(60)
    expect(lock).toBe(granted)
    expect(isDatabaseBlocked()).toBe(false)
    expect(reloads).toBe(0)
  })

  test("clears the blocked screen when the request fails", async () => {
    const pending = acquireDatabaseLock("account", {
      onLost: ignoreLoss,
      reload: ignoreLoss,
      hold: async () => {
        await Bun.sleep(30)
        throw new Error("refused")
      },
      graceMs: 5,
    })
    await expect(pending).rejects.toThrow("refused")
    expect(isDatabaseBlocked()).toBe(false)
  })

  test("shows the blocked screen after the grace delay, then reloads the page", async () => {
    let reloads = 0
    const page = observed(
      acquireDatabaseLock("account", {
        onLost: ignoreLoss,
        reload: () => {
          reloads += 1
        },
        hold: () => Bun.sleep(40).then(() => granted),
        graceMs: 5,
      }),
    )
    await Bun.sleep(20)
    expect(isDatabaseBlocked()).toBe(true)
    await Bun.sleep(50)
    expect(reloads).toBe(1)
    expect(page.lock).toBeNull()
  })
})
