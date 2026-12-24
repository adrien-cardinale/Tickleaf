import type { Db } from "@tickleaf/db"
import { sql } from "@tickleaf/db/orm"
import { labels } from "@/lib/labels"
import { needsUpkeep, type SharingRemote } from "@/lib/sharing"
import { isCut } from "@/lib/sharing/rotation-notice"
import { hasHeldMoves, releaseHeldMoves } from "../services/held-moves"
import { createLiveSync, type LiveSyncTimings } from "./live-sync"
import { isLogClosed, type SyncReport, waitForNews } from "./sync-client"
import { EMPTY_REPORT } from "./sync-run"
import { createSyncRunner, type SyncRunner } from "./sync-runner"
import {
  absoluteServerUrl,
  type LogOutcome,
  listActiveSpaces,
  logSyncConfig,
  outcomeOf,
  type PersonalLog,
  type SyncBase,
  synchronizeLog,
} from "./sync-spaces"
import { countPendingRows, type LogScope, PERSONAL_LOG } from "./sync-tables"
import { type DbAccess, type FetchLike, SyncError } from "./sync-transport"

export type LogStatus = { state: "idle" | "syncing" | "offline" | "error"; lastError: string | null }

export type SyncOutcome = { ok: true; report: SyncReport } | { ok: false; message: string }

/** The sharing side of the synchronization; both return the spaces that need a run right away. */
export type SpaceUpkeep = {
  settle(): Promise<string[]>
  maintain(remote: Omit<SharingRemote, "masterKey">): Promise<string[]>
}

export type SyncEngineOptions = {
  access: DbAccess
  fetch: FetchLike
  personal(): PersonalLog | null
  upkeep: SpaceUpkeep
  /** Received rows may have changed what the screens show. */
  onData(): void
  /** Rows of attached files were received or sent: their content can travel. */
  onAttachments(): void
  onStatus(): void
  pushDelays?: { personalMs: number; sharedMs: number }
  liveTimings?: Partial<LiveSyncTimings>
}

export type SyncEngine = {
  statusOf(scope: LogScope): LogStatus
  /** What the actions of lib/sharing need to reach the relays. They must not run inside a synchronization. */
  remote(): Omit<SharingRemote, "masterKey">
  syncLog(scope: LogScope): Promise<SyncOutcome>
  syncAll(): Promise<SyncOutcome>
  /** Stops the running personal synchronization, prepares the new relay, then synchronizes with it. */
  replacePersonal(prepare: () => Promise<void>): Promise<SyncOutcome>
  /** Sends local changes soon: within a second for shared rows, a few seconds later for the others. */
  pushSoon(): void
  /** Follows the logs in real time until `unwatch`. */
  watch(): void
  unwatch(): void
  stop(): Promise<void>
}

const PUSH_DELAYS = { personalMs: 5_000, sharedMs: 400 }
const IDLE: LogStatus = { state: "idle", lastError: null }

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : labels.sync.errors.unexpected
}

function failedStatus(error: unknown): LogStatus {
  const isOffline = error instanceof SyncError && error.kind === "network"
  return { state: isOffline ? "offline" : "error", lastError: messageOf(error) }
}

function toOutcome(outcome: LogOutcome): SyncOutcome {
  return outcome.ok ? { ok: true, report: outcome.report } : { ok: false, message: messageOf(outcome.error) }
}

function combined(outcomes: SyncOutcome[]): SyncOutcome {
  const report: SyncReport = { ...EMPTY_REPORT }
  for (const outcome of outcomes) {
    if (!outcome.ok) return outcome
    report.pulled += outcome.report.pulled
    report.pushed += outcome.report.pushed
    report.attachments += outcome.report.attachments
    report.cursor = Math.max(report.cursor, outcome.report.cursor)
  }
  return { ok: true, report }
}

async function changeCount(db: Db): Promise<number> {
  const [row] = await db.select({ count: sql<number>`total_changes()` }).from(sql`(select 1)`)
  return row?.count ?? 0
}

export function createSyncEngine(options: SyncEngineOptions): SyncEngine {
  const { access, fetch, personal, upkeep, onData, onAttachments, onStatus } = options
  const delays = options.pushDelays ?? PUSH_DELAYS
  const runners = new Map<LogScope, SyncRunner<SyncOutcome>>()
  const statuses = new Map<LogScope, LogStatus>()
  const timers = new Map<LogScope, ReturnType<typeof setTimeout>>()
  let fullRun: Promise<SyncOutcome> | null = null
  let stopped = false

  function runnerOf(scope: LogScope): SyncRunner<SyncOutcome> {
    const runner = runners.get(scope) ?? createSyncRunner<SyncOutcome>()
    runners.set(scope, runner)
    return runner
  }

  function setStatus(scope: LogScope, status: LogStatus): void {
    statuses.set(scope, status)
    onStatus()
  }

  function baseFor(signal?: AbortSignal): SyncBase {
    return { access, fetch, signal, personal: personal() }
  }

  async function runLog(scope: LogScope, signal: AbortSignal): Promise<SyncOutcome> {
    setStatus(scope, { state: "syncing", lastError: statuses.get(scope)?.lastError ?? null })
    const wasHolding = scope !== PERSONAL_LOG && (await access(hasHeldMoves))
    const outcome = await outcomeOf(scope, synchronizeLog(baseFor(signal), scope))
    // A failed run may have received changes before failing.
    if (!outcome.ok || outcome.report.pulled > 0) onData()
    if (!outcome.ok || outcome.report.attachments > 0) onAttachments()
    setStatus(scope, outcome.ok ? IDLE : failedStatus(outcome.error))
    if (outcome.ok && outcome.report.pushed > 0) live.wrote(scope)
    if (wasHolding) await sendReleased()
    if (outcome.ok) await pushLeftovers(scope)
    // A change to a shared task can move my reminder, which travels in my own log.
    const hasNews = outcome.ok && outcome.report.pulled + outcome.report.pushed > 0
    if (scope !== PERSONAL_LOG && hasNews) await pushLeftovers(PERSONAL_LOG)
    if (scope === PERSONAL_LOG && outcome.ok && outcome.report.pulled > 0) await pushWaitingSpaces()
    return toOutcome(outcome)
  }

  // The space has what I moved there: until my own log says that it left my lists, my other devices show it twice.
  async function sendReleased(): Promise<void> {
    if (stopped || !personal()) return
    // A run in progress may have read my log before the release.
    await runnerOf(PERSONAL_LOG).settled()
    if ((await access((db) => countPendingRows(db, PERSONAL_LOG))) > 0) await syncEach([PERSONAL_LOG])
  }

  async function syncEach(scopes: readonly LogScope[]): Promise<SyncOutcome[]> {
    return Promise.all(scopes.map((scope) => runnerOf(scope).joinOrStart((signal) => runLog(scope, signal))))
  }

  /** The upkeep only names the spaces with rows to send; it can also change what is shown and the personal log. */
  async function keepUp(work: () => Promise<string[]>): Promise<SyncOutcome[]> {
    const before = await access(changeCount)
    const opened = await work().catch(() => [])
    if ((await access(changeCount)) !== before) {
      onData()
      await pushLeftovers(PERSONAL_LOG)
    }
    return syncEach(opened)
  }

  /** Follows new keys and spaces left elsewhere, then reads the logs this opened. */
  function settle(): Promise<SyncOutcome[]> {
    return keepUp(upkeep.settle)
  }

  async function syncThenSettle(scope: LogScope): Promise<SyncOutcome> {
    const outcomes = await syncEach([scope])
    return combined([...outcomes, ...(await settle())])
  }

  // Leaving a space erases its rows: the run must have started after the last change, and must have succeeded.
  async function syncSpace(spaceId: string): Promise<void> {
    await runnerOf(spaceId).settled()
    const [outcome] = await syncEach([spaceId])
    if (outcome?.ok !== false || (await access((db) => isLogClosed(db, spaceId)))) return
    throw new Error(outcome.message)
  }

  function remote(): Omit<SharingRemote, "masterKey"> {
    const own = personal()
    return { fetch, syncSpace, personal: own ? { ...own, serverUrl: absoluteServerUrl(own.serverUrl) } : undefined }
  }

  /** The slower care of spaces, over the network: looks for lost keys, removes old invitations. */
  function maintain(): Promise<SyncOutcome[]> {
    return keepUp(() => upkeep.maintain(remote()))
  }

  // A shortened log takes no change until the upkeep has made sure that its key is still the right one, and whoever
  // left a space can read it until its key changes.
  async function syncLog(scope: LogScope): Promise<SyncOutcome> {
    const outcome = await syncThenSettle(scope)
    if (!outcome.ok || scope === PERSONAL_LOG || !(await access((db) => needsUpkeep(db, scope)))) return outcome
    return combined([outcome, ...(await maintain())])
  }

  async function runAll(): Promise<SyncOutcome> {
    const own = personal() ? [await syncThenSettle(PERSONAL_LOG)] : []
    const active = await access(listActiveSpaces)
    const shared = await syncEach(active.map(({ id }) => id))
    const settled = await settle()
    const maintained = stopped ? [] : await maintain()
    return combined([...own, ...shared, ...settled, ...maintained])
  }

  function pushLater(scope: LogScope): void {
    clearTimeout(timers.get(scope))
    if (stopped) return
    const delay = scope === PERSONAL_LOG ? delays.personalMs : delays.sharedMs
    timers.set(
      scope,
      setTimeout(() => {
        timers.delete(scope)
        void syncLog(scope).catch(() => undefined)
      }, delay),
    )
  }

  // A change made during the run, after its log was read, would otherwise wait for the next one.
  async function pushLeftovers(scope: LogScope): Promise<void> {
    if (timers.has(scope) || (scope === PERSONAL_LOG && !personal())) return
    const isWaiting = await access(async (db) => {
      if (scope === PERSONAL_LOG) await releaseHeldMoves(db)
      return (await countPendingRows(db, scope)) > 0 && (scope === PERSONAL_LOG || !(await isCut(db, scope)))
    })
    if (isWaiting) pushLater(scope)
  }

  async function pushWaitingSpaces(): Promise<void> {
    const waiting = await access(async (db) => {
      const scopes: string[] = []
      for (const { id } of await listActiveSpaces(db)) if ((await countPendingRows(db, id)) > 0) scopes.push(id)
      return scopes
    })
    for (const scope of waiting) pushLater(scope)
  }

  async function pushChangedLogs(): Promise<void> {
    if (personal()) pushLater(PERSONAL_LOG)
    await pushWaitingSpaces()
  }

  function cancelPushes(): void {
    for (const timer of timers.values()) clearTimeout(timer)
    timers.clear()
  }

  const live = createLiveSync({
    logs: async () => {
      const active = await access(listActiveSpaces)
      return [...(personal() ? [PERSONAL_LOG] : []), ...active.map(({ id }) => id)]
    },
    listen: async (scope, waitSeconds, signal) => {
      const config = await logSyncConfig(baseFor(signal), scope)
      return config ? waitForNews(config, waitSeconds) : "unheld"
    },
    synchronize: async (scope) => (await syncLog(scope)).ok,
    timings: options.liveTimings,
  })

  return {
    statusOf: (scope) => statuses.get(scope) ?? IDLE,
    remote,
    syncLog,
    syncAll() {
      cancelPushes()
      fullRun ??= runAll().finally(() => {
        fullRun = null
      })
      return fullRun
    },
    replacePersonal: (prepare) =>
      runnerOf(PERSONAL_LOG).replace(async (signal) => {
        await prepare()
        return runLog(PERSONAL_LOG, signal)
      }),
    pushSoon: () => void pushChangedLogs().catch(() => undefined),
    watch() {
      stopped = false
      live.start()
    },
    unwatch: live.stop,
    async stop() {
      stopped = true
      live.stop()
      cancelPushes()
      await fullRun?.catch(() => undefined)
      await Promise.all([...runners.values()].map((runner) => runner.settled()))
    },
  }
}
