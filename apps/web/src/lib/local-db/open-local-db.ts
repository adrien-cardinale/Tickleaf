import { createProxyDb, type Db, NewerDatabaseError, runMigrations } from "@tickleaf/db"
import { toast } from "sonner"
import type { Database } from "sql.js"
import type { Vault } from "@/lib/crypto/envelope"
import { labels } from "@/lib/labels"
import { type CurrentPersistence, currentPersistence, readDatabaseCopies, untakenCopy } from "./database-copies"
import { acquireDatabaseLock, type DatabaseLock } from "./database-lock"
import { takeOlderChanges } from "./older-changes"
import { createAutoSaver, type Persistence, unseal, withEncryption, withWriteGuard } from "./persistence"
import { requestPersistentStorage } from "./persistent-storage"
import { createSerialQueue } from "./serial-queue"
import { openSqlJsDatabase } from "./sqljs-db"
import { applyConnectionPragmas, createSqlJsExecutor, isWriteStatement } from "./sqljs-executor"

const SAVE_DELAY_MS = 500
const SAVE_FAILED_TOAST_ID = "local-save"
const OLDER_CHANGES_TOAST_ID = "older-changes"

let surrendered = false
let closePrevious: (() => Promise<void>) | null = null

export type LocalDatabase = {
  isNew: boolean
  run<Result>(task: (db: Db) => Promise<Result>): Promise<Result>
  flush(): Promise<void>
  erase(): Promise<void>
}

function exportSnapshot(database: Database): Uint8Array {
  const bytes = database.export()
  applyConnectionPragmas(database)
  return bytes
}

function reportSaveFailure(error: unknown): void {
  console.error("Sauvegarde de la base locale impossible", error)
  toast.error(labels.boot.saveFailed, { id: SAVE_FAILED_TOAST_ID })
}

function flushWhenHidden(flush: () => Promise<void>): void {
  const flushQuietly = () => void flush().catch(() => undefined)
  window.addEventListener("pagehide", flushQuietly)
  window.addEventListener("beforeunload", flushQuietly)
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushQuietly()
  })
}

function surrenderPage(): void {
  surrendered = true
  window.location.reload()
}

function surrenderWhenResumed(): void {
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) surrenderPage()
  })
}

function guarded(persistence: CurrentPersistence, vault: Vault): Persistence {
  return withEncryption(
    withWriteGuard(persistence, () => !surrendered),
    vault,
  )
}

/** Runs a task on copies of a database, brought up to date in memory only. */
async function withCopies<Result>(
  copies: readonly (Uint8Array | null)[],
  vault: Vault,
  task: (dbs: (Db | null)[]) => Promise<Result>,
): Promise<Result> {
  const opened: Database[] = []
  try {
    const dbs: (Db | null)[] = []
    for (const copy of copies) {
      if (copy === null) {
        dbs.push(null)
        continue
      }
      const database = await openSqlJsDatabase(await unseal(copy, vault))
      opened.push(database)
      const db = createProxyDb(createSqlJsExecutor(database))
      await runMigrations(db)
      dbs.push(db)
    }
    return await task(dbs)
  } finally {
    for (const database of opened) database.close()
  }
}

/** Brings in what was done with an older version since the last time. Returns whether it is done. */
async function bringOlderChanges(db: Db, vault: Vault, older: Uint8Array, taken: Uint8Array | null): Promise<boolean> {
  try {
    const metDeleted = await withCopies([older, taken], vault, async ([now, base]) =>
      now ? db.transaction((tx) => takeOlderChanges(tx, { now, taken: base ?? null })) : false,
    )
    if (metDeleted)
      toast.warning(labels.boot.olderChanges, { id: OLDER_CHANGES_TOAST_ID, duration: Number.POSITIVE_INFINITY })
    return true
  } catch (error) {
    // The copy stays where it is, and is tried again the next time: it must not keep anyone from their tasks.
    console.error("Modifications faites avec une ancienne version illisibles", error)
    return false
  }
}

async function openLockedDatabase(accountId: string, vault: Vault, lock: DatabaseLock): Promise<LocalDatabase> {
  const copies = await readDatabaseCopies(accountId)
  const current = currentPersistence(accountId)
  const persistence = guarded(current, vault)
  const initialBytes = copies.current ?? copies.older
  const database = await openSqlJsDatabase(initialBytes && (await unseal(initialBytes, vault)))
  const queue = createSerialQueue()
  const saver = createAutoSaver({
    persistence,
    delayMs: SAVE_DELAY_MS,
    exportBytes: () => queue(async () => exportSnapshot(database)),
    onError: reportSaveFailure,
  })
  const db = createProxyDb(
    createSqlJsExecutor(database, (sql) => {
      if (isWriteStatement(sql)) saver.schedule()
    }),
  )
  try {
    await runMigrations(db)
    const untaken = untakenCopy(copies)
    if (untaken && (copies.current === null || (await bringOlderChanges(db, vault, untaken, copies.taken)))) {
      current.noteTaken(untaken)
      saver.schedule()
    }
    await saver.flush()
  } catch (error) {
    await saver.stop()
    if (error instanceof NewerDatabaseError) throw new Error(labels.boot.newerDatabase)
    throw error
  }
  flushWhenHidden(() => saver.flush())
  closePrevious = async () => {
    await saver.flush().catch(() => undefined)
    await saver.stop()
    lock.release()
  }
  return {
    isNew: initialBytes === null,
    run: (task) => queue(() => task(db)),
    flush: () => saver.flush(),
    erase: async () => {
      await saver.stop()
      await persistence.remove()
    },
  }
}

async function closePreviousDatabase(): Promise<void> {
  const close = closePrevious
  closePrevious = null
  await close?.()
}

export async function openLocalDb(accountId: string, vault: Vault): Promise<LocalDatabase> {
  if (typeof indexedDB === "undefined") throw new Error(labels.boot.noIndexedDb)
  await closePreviousDatabase()
  const lock = await acquireDatabaseLock(accountId, {
    onLost: surrenderPage,
    reload: () => window.location.reload(),
  })
  try {
    const database = await openLockedDatabase(accountId, vault, lock)
    surrenderWhenResumed()
    void requestPersistentStorage()
    return database
  } catch (error) {
    lock.release()
    throw error
  }
}
