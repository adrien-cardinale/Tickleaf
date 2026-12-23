import { useSyncExternalStore } from "react"
import { getCurrentAccount } from "@/lib/account/current-account"
import { getVault } from "@/lib/crypto/current-vault"
import { getLocalDatabase } from "@/lib/local-db/current-database"
import { onLocalWrite } from "@/lib/queries"
import { createSyncRunner } from "@/lib/sync/sync-runner"
import type { DbAccess } from "@/lib/sync/sync-transport"
import { isFileError } from "./file-error"
import type { FileContext } from "./file-logs"
import { createRemoteOf } from "./file-remotes"
import { type FileSyncReport, syncFiles } from "./file-sync"
import { openFileStore } from "./idb-file-store"

const SYNC_INTERVAL_MS = 5 * 60 * 1000
// Longer than the delay of the task sync after a write: the relay must know the account before its files.
const WRITE_DELAY_MS = 10 * 1000
const CONTINUE_DELAY_MS = 60 * 1000
export const PREFETCH_BYTES = 1024 * 1024

export type FileSyncState = { isSyncing: boolean; report: FileSyncReport | null }

let state: FileSyncState = { isSyncing: false, report: null }
let context: FileContext | null = null
let timer: ReturnType<typeof setTimeout> | null = null
let started = false
let stopped = false
let changedDuringRun = false
const listeners = new Set<() => void>()
const corruptIds = new Set<string>()
const runner = createSyncRunner<FileSyncReport | null>()

function setState(changes: Partial<FileSyncState>): void {
  state = { ...state, ...changes }
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useFileSyncState(): FileSyncState {
  return useSyncExternalStore(subscribe, () => state)
}

/** The files of the open account. Every page load opens a single account. */
export function fileContext(): FileContext {
  if (context) return context
  const access: DbAccess = (task) => getLocalDatabase().run(task)
  context = { access, files: openFileStore(getCurrentAccount().id, getVault()), remoteOf: createRemoteOf(access) }
  return context
}

function delayAfter({ hasMore }: FileSyncReport): number {
  if (hasMore) return CONTINUE_DELAY_MS
  return changedDuringRun ? WRITE_DELAY_MS : SYNC_INTERVAL_MS
}

async function runFileSync(signal: AbortSignal): Promise<FileSyncReport | null> {
  changedDuringRun = false
  setState({ isSyncing: true })
  try {
    const report = await syncFiles({ ...fileContext(), signal, prefetchBytes: PREFETCH_BYTES, skip: corruptIds })
    for (const id of report.corrupt) corruptIds.add(id)
    setState({ report })
    schedule(delayAfter(report))
    return report
  } catch (error) {
    if (isFileError(error, "interrupted")) return null
    schedule(SYNC_INTERVAL_MS)
    throw error
  } finally {
    setState({ isSyncing: false })
  }
}

export function syncFilesNow(): Promise<FileSyncReport | null> {
  return stopped ? Promise.resolve(null) : runner.joinOrStart(runFileSync)
}

function syncInBackground(): void {
  void syncFilesNow().catch((error: unknown) => console.error("Synchronisation des fichiers impossible", error))
}

function schedule(delayMs: number): void {
  if (timer !== null) clearTimeout(timer)
  timer = stopped ? null : setTimeout(syncInBackground, delayMs)
}

function syncAfterWrite(): void {
  if (state.isSyncing) changedDuringRun = true
  else schedule(WRITE_DELAY_MS)
}

export function startFileSync(): void {
  if (started) return
  started = true
  onLocalWrite(syncAfterWrite)
  window.addEventListener("online", () => schedule(WRITE_DELAY_MS))
  schedule(WRITE_DELAY_MS)
}

export async function stopFileSync(): Promise<void> {
  stopped = true
  if (timer !== null) clearTimeout(timer)
  await runner.replace(async () => null)
}
