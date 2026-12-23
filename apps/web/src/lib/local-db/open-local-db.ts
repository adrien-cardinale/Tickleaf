import { createProxyDb, type Db, runMigrations } from "@tickleaf/db"
import { toast } from "sonner"
import type { Database } from "sql.js"
import type { Vault } from "@/lib/crypto/envelope"
import { labels } from "@/lib/labels"
import { acquireDatabaseLock, type DatabaseLock } from "./database-lock"
import {
  createAutoSaver,
  createPersistence,
  databaseEntry,
  type Persistence,
  withEncryption,
  withWriteGuard,
} from "./persistence"
import { requestPersistentStorage } from "./persistent-storage"
import { createSerialQueue } from "./serial-queue"
import { openSqlJsDatabase } from "./sqljs-db"
import { applyConnectionPragmas, createSqlJsExecutor, isWriteStatement } from "./sqljs-executor"

const SAVE_DELAY_MS = 500
const SAVE_FAILED_TOAST_ID = "local-save"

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

function databasePersistence(accountId: string, vault: Vault): Persistence {
  const guarded = withWriteGuard(createPersistence(databaseEntry(accountId)), () => !surrendered)
  return withEncryption(guarded, vault)
}

async function openLockedDatabase(accountId: string, vault: Vault, lock: DatabaseLock): Promise<LocalDatabase> {
  const persistence = databasePersistence(accountId, vault)
  const initialBytes = await persistence.load()
  const database = await openSqlJsDatabase(initialBytes)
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
    await saver.flush()
  } catch (error) {
    await saver.stop()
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
