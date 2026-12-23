import { useSyncExternalStore } from "react"
import { newId } from "@/lib/services/clock"

const GRACE_MS = 1000
const ANSWER_DELAY_MS = 250
const RETRY_DELAY_MS = 500

export type DatabaseLock = { release(): void }

export type ChannelTimings = { answerDelayMs: number; retryDelayMs: number }

type LockMessage =
  | { kind: "claim"; from: string }
  | { kind: "refused"; from: string; to: string }
  | { kind: "acquired"; from: string }

type LockHolder = (name: string, onLost: () => void) => Promise<DatabaseLock>

type AcquireOptions = {
  onLost: () => void
  reload: () => void
  hold?: LockHolder
  graceMs?: number
}

const UNPROTECTED: DatabaseLock = { release: () => undefined }

let blocked = false
const listeners = new Set<() => void>()

function setBlocked(value: boolean): void {
  blocked = value
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function isDatabaseBlocked(): boolean {
  return blocked
}

export function useDatabaseBlocked(): boolean {
  return useSyncExternalStore(subscribe, isDatabaseBlocked)
}

export function holdWebLock(
  locks: Pick<LockManager, "request">,
  name: string,
  onLost: () => void,
): Promise<DatabaseLock> {
  return new Promise((resolve, reject) => {
    let granted = false
    const holdUntilReleased = () =>
      new Promise<void>((release) => {
        granted = true
        resolve({ release })
      })
    locks.request(name, holdUntilReleased).catch((error: unknown) => {
      if (granted) onLost()
      else reject(error)
    })
  })
}

function sleep(delayMs: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, delayMs))
}

export async function holdChannelLock(
  name: string,
  onLost: () => void,
  { answerDelayMs, retryDelayMs }: ChannelTimings = { answerDelayMs: ANSWER_DELAY_MS, retryDelayMs: RETRY_DELAY_MS },
): Promise<DatabaseLock> {
  const channel = new BroadcastChannel(name)
  const self = newId()
  let phase: "waiting" | "claiming" | "held" = "waiting"
  let refused = false
  const send = (message: LockMessage) => channel.postMessage(message)

  const answerClaim = (from: string) => {
    if (phase === "held" || (phase === "claiming" && self < from)) send({ kind: "refused", from: self, to: from })
    else refused = true
  }

  channel.onmessage = ({ data }: MessageEvent<LockMessage>) => {
    if (data.kind === "claim") answerClaim(data.from)
    if (data.kind === "refused" && data.to === self) refused = true
    if (data.kind === "acquired" && phase === "held") {
      channel.close()
      onLost()
    }
  }

  const claim = async (): Promise<boolean> => {
    refused = false
    phase = "claiming"
    send({ kind: "claim", from: self })
    await sleep(answerDelayMs)
    phase = refused ? "waiting" : "held"
    return !refused
  }

  while (!(await claim())) await sleep(retryDelayMs)
  send({ kind: "acquired", from: self })
  return { release: () => channel.close() }
}

const holdBestLock: LockHolder = async (name, onLost) => {
  // Browsers hide navigator.locks on insecure origins, such as a relay served over plain HTTP on a LAN.
  const locks: LockManager | undefined = navigator.locks
  if (locks) return holdWebLock(locks, name, onLost)
  if (typeof BroadcastChannel !== "undefined") return holdChannelLock(name, onLost)
  return UNPROTECTED
}

export async function acquireDatabaseLock(
  accountId: string,
  { onLost, reload, hold = holdBestLock, graceMs = GRACE_MS }: AcquireOptions,
): Promise<DatabaseLock> {
  const graceTimer = setTimeout(() => setBlocked(true), graceMs)
  try {
    const lock = await hold(`tickleaf-database:${accountId}`, onLost)
    if (!blocked) return lock
  } catch (error) {
    setBlocked(false)
    throw error
  } finally {
    clearTimeout(graceTimer)
  }
  // The other tab may have removed or switched the account meanwhile: only a fresh page reads the right one.
  reload()
  return new Promise(() => undefined)
}
