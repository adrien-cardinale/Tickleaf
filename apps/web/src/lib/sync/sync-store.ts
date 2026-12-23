import type { QueryClient } from "@tanstack/react-query"
import type { SpaceRow } from "@tickleaf/db"
import { useSyncExternalStore } from "react"
import { changeAccount } from "@/lib/account/accounts"
import { getCurrentAccount, setCurrentAccount } from "@/lib/account/current-account"
import { getVault } from "@/lib/crypto/current-vault"
import { readRecoveryKey } from "@/lib/crypto/onboarding"
import { syncFilesNow } from "@/lib/files/file-sync-store"
import { labels } from "@/lib/labels"
import { getLocalDatabase } from "@/lib/local-db/current-database"
import { invalidateData, onLocalWrite } from "@/lib/queries"
import { runtimeFetch } from "@/lib/runtime"
import {
  type Invite,
  inviteToSpace,
  maintainSpaces,
  type SharingRemote,
  settleSpaces,
  syncToLatest,
} from "@/lib/sharing"
import { resolveServerUrl } from "./server-url"
import { type DbAccess, deleteRemoteAccount } from "./sync-client"
import { createSyncEngine, type LogStatus, type SyncOutcome } from "./sync-engine"
import { restartFromLog } from "./sync-log-identity"
import { readSyncSettings } from "./sync-settings"
import { listActiveSpaces, type PersonalLog } from "./sync-spaces"
import { countPendingRows, PERSONAL_LOG } from "./sync-tables"

export type { SyncOutcome } from "./sync-engine"

const SYNC_INTERVAL_MS = 5 * 60 * 1000

export type SyncStatus = "idle" | "syncing" | "error" | "offline" | "local"

export type SpaceSyncState = { id: string; pendingCount: number; lastAt: string | null } & LogStatus

export type SyncState = {
  status: SyncStatus
  serverUrl: string | null
  lastAt: string | null
  lastError: string | null
  pendingCount: number
  /** One entry per shared space whose log is followed. */
  spaces: SpaceSyncState[]
}

type LogCounters = { pendingCount: number; lastAt: string | null }

let state: SyncState = {
  status: "idle",
  serverUrl: null,
  lastAt: null,
  lastError: null,
  pendingCount: 0,
  spaces: [],
}
let personalCounters: LogCounters = { pendingCount: 0, lastAt: null }
let spaceCounters: (LogCounters & { id: string })[] = []
const listeners = new Set<() => void>()
let queryClient: QueryClient | null = null
let started = false
let paused = false

const access: DbAccess = (task) => getLocalDatabase().run(task)

function personalLog(): PersonalLog | null {
  const serverUrl = resolveServerUrl()
  return serverUrl === null ? null : { serverUrl, vault: getVault() }
}

const engine = createSyncEngine({
  access,
  fetch: runtimeFetch,
  personal: personalLog,
  upkeep: {
    settle: async () => {
      const masterKey = await readRecoveryKey()
      return access((db) => settleSpaces(db, masterKey))
    },
    maintain: async (remote) => maintainSpaces(access, { ...remote, masterKey: await readRecoveryKey() }),
  },
  onData: () => {
    if (queryClient) void invalidateData(queryClient)
  },
  onAttachments: () => void syncFilesNow().catch(() => undefined),
  onStatus: () => {
    publishState()
    void refreshSyncState().catch(() => undefined)
  },
})

function overallStatus(serverUrl: string | null, logs: readonly LogStatus[]): SyncStatus {
  if (serverUrl === null && logs.length === 0) return "local"
  const order = ["syncing", "error", "offline"] as const
  return order.find((candidate) => logs.some((log) => log.state === candidate)) ?? "idle"
}

function latest(dates: readonly (string | null)[]): string | null {
  return dates.reduce((left, right) => (right !== null && (left === null || right > left) ? right : left), null)
}

function publishState(): void {
  const serverUrl = resolveServerUrl()
  const spaces = spaceCounters.map((counters) => ({ ...counters, ...engine.statusOf(counters.id) }))
  const logs = [...(serverUrl === null ? [] : [engine.statusOf(PERSONAL_LOG)]), ...spaces]
  state = {
    serverUrl,
    spaces,
    status: overallStatus(serverUrl, logs),
    lastError: logs.find((log) => log.lastError !== null)?.lastError ?? null,
    lastAt: serverUrl === null ? latest(spaces.map(({ lastAt }) => lastAt)) : personalCounters.lastAt,
    pendingCount: spaces.reduce((total, space) => total + space.pendingCount, personalCounters.pendingCount),
  }
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function getSyncState(): SyncState {
  return state
}

export function useSyncState(): SyncState {
  return useSyncExternalStore(subscribe, getSyncState)
}

/** The account itself has a relay. */
export function isSyncConfigured(current: SyncState = state): boolean {
  return current.serverUrl !== null
}

/** Something can be synchronized: the account, or a shared space that has its own relay. */
export function canSynchronize(current: SyncState = state): boolean {
  return isSyncConfigured(current) || current.spaces.length > 0
}

async function refreshSyncState(): Promise<void> {
  const counters = await access(async (db) => {
    const countersOf = async (scope: string | null): Promise<LogCounters> => ({
      pendingCount: await countPendingRows(db, scope),
      lastAt: (await readSyncSettings(db, scope)).lastAt,
    })
    const spaces = []
    for (const { id } of await listActiveSpaces(db)) spaces.push({ id, ...(await countersOf(id)) })
    return { personal: await countersOf(PERSONAL_LOG), spaces }
  })
  personalCounters = counters.personal
  spaceCounters = counters.spaces
  publishState()
}

export async function syncNow(): Promise<SyncOutcome> {
  await refreshSyncState()
  if (!canSynchronize()) return { ok: false, message: labels.sync.state.local }
  return engine.syncAll()
}

/** Synchronizes one space right away. Returns it as it is then: its key, and so its id, may have changed. */
export function syncSpaceNow(spaceId: string): Promise<SpaceRow> {
  return syncToLatest(access, engine.syncLog, spaceId)
}

/** Creates a link to a space, under the key it has once everything is exchanged. */
export async function inviteNow(spaceId: string, expiresInDays?: number): Promise<Invite> {
  return inviteToSpace(access, await sharingRemote(), engine.syncLog, spaceId, expiresInDays)
}

/** Sends what waits in my own log, for my other devices. */
export async function syncPersonalNow(): Promise<void> {
  if (personalLog()) await engine.syncLog(PERSONAL_LOG)
}

/** What lib/sharing needs to invite, join, leave or remove someone. Never call it from inside a synchronization. */
export async function sharingRemote(): Promise<SharingRemote> {
  return { ...engine.remote(), masterKey: await readRecoveryKey() }
}

function syncInBackground(): void {
  if (!paused) void syncNow().catch(() => undefined)
}

function scheduleAfterWrite(): void {
  void refreshSyncState().catch(() => undefined)
  if (!paused) engine.pushSoon()
}

async function adoptServerUrl(serverUrl: string | null): Promise<void> {
  const account = getCurrentAccount()
  await changeAccount(account.id, { serverUrl })
  setCurrentAccount({ ...account, serverUrl })
  await access((db) => db.transaction((tx) => restartFromLog(tx, null)))
}

export async function changeServerUrl(serverUrl: string | null): Promise<SyncOutcome> {
  const outcome = await engine.replacePersonal(() => adoptServerUrl(serverUrl))
  return serverUrl === null ? { ok: false, message: labels.sync.state.local } : outcome
}

let intervalTimer: ReturnType<typeof setInterval> | null = null

function startFollowing(): void {
  paused = false
  intervalTimer ??= setInterval(syncInBackground, SYNC_INTERVAL_MS)
  engine.watch()
  if (document.visibilityState === "hidden") engine.unwatch()
}

export async function stopSync(): Promise<void> {
  paused = true
  if (intervalTimer !== null) clearInterval(intervalTimer)
  intervalTimer = null
  await engine.stop()
}

export async function deleteServerAccount(): Promise<void> {
  const personal = personalLog()
  if (personal === null) throw new Error(labels.sync.state.local)
  await stopSync()
  try {
    await deleteRemoteAccount({ ...personal, fetch: runtimeFetch, access })
  } catch (error) {
    startFollowing()
    throw error
  }
}

// Held requests would drain a phone in the background, where systems cut them anyway.
function syncOnVisibilityChange(): void {
  if (document.visibilityState === "hidden") engine.unwatch()
  else if (!paused) engine.watch()
  syncInBackground()
}

// Held requests started before the network came back may never answer.
function reconnect(): void {
  if (paused) return
  engine.unwatch()
  if (document.visibilityState !== "hidden") engine.watch()
  syncInBackground()
}

export function startSyncScheduler(client: QueryClient): void {
  queryClient = client
  if (started) return
  started = true
  onLocalWrite(scheduleAfterWrite)
  document.addEventListener("visibilitychange", syncOnVisibilityChange)
  window.addEventListener("pagehide", syncInBackground)
  window.addEventListener("online", reconnect)
  startFollowing()
  syncInBackground()
}
