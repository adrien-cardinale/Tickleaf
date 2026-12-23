import { Database } from "bun:sqlite"
import { mkdirSync } from "node:fs"
import { dirname } from "node:path"
import type { Credentials } from "./auth"
import { createFileStore, type FileStore } from "./file-store"
import { prepareSchema } from "./schema"

export const MAX_PAGE_BYTES = 8 * 1024 * 1024

export type LogEntry = { seq: number; data: string }
export type LogPage = { entries: LogEntry[]; cursor: number; hasMore: boolean }
export type LogStatus = { logId: string | null; lastSeq: number; usedBytes: number; maxBytes: number }
export type AccessRefusal = { kind: "unauthorized" } | { kind: "account-deleted" }
export type WriteRefusal =
  | AccessRefusal
  | { kind: "signup-closed" }
  | { kind: "quota-exceeded" }
  | { kind: "server-full" }
export type AppendResult = { kind: "ok"; seq: number; logId: string } | WriteRefusal
export type CompactResult = { kind: "ok" } | { kind: "out-of-range" }
export type AccessResult = "ok" | "unauthorized" | "unknown" | "deleted"

/** `sponsor`: an existing account that opens this log while signups are closed. */
export type AppendOptions = { snapshot?: boolean; sponsor?: Credentials | null }

export type Store = {
  append(userId: string, secretHash: string, data: string, options?: AppendOptions): AppendResult
  check(userId: string, secretHash: string): AccessResult
  read(userId: string, since: number, limit: number): LogPage
  status(userId: string): LogStatus
  deleteThrough(userId: string, through: number): CompactResult
  deleteUser(userId: string): void
  files: FileStore
  close(): void
}

export type StoreOptions = { allowSignup?: boolean; maxUserBytes?: number; maxTotalBytes?: number }

// Assez large pour des années de journal chiffré, assez étroit pour protéger le disque.
export const DEFAULT_MAX_USER_BYTES = 512 * 1024 * 1024
export const DEFAULT_MAX_TOTAL_BYTES = 10 * 1024 * 1024 * 1024
const SNAPSHOT_QUOTA_FACTOR = 2

type UserRow = { secret_hash: string; log_id: string; used_bytes: number; file_bytes: number }
type MetaRow = { seq: number; size: number }

export function hashesMatch(expected: string, actual: string): boolean {
  const left = Buffer.from(expected)
  const right = Buffer.from(actual)
  return left.length === right.length && crypto.timingSafeEqual(left, right)
}

function storedBytesOf(user: UserRow | null): number {
  return (user?.used_bytes ?? 0) + (user?.file_bytes ?? 0)
}

function createLogId(): string {
  return crypto.randomUUID().replaceAll("-", "")
}

function openDatabase(path: string): Database {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true })
  const db = new Database(path, { create: true })
  db.run("pragma journal_mode = wal")
  db.run("pragma foreign_keys = on")
  prepareSchema(db, path)
  return db
}

// Les pages occupées comptent aussi les index et les comptes supprimés, que la somme des données ignorerait.
function createDiskGauge(db: Database): () => number {
  const pageSize = db.query<{ page_size: number }, []>("pragma page_size").get()?.page_size ?? 0
  const pageCount = db.query<{ page_count: number }, []>("pragma page_count")
  const freePages = db.query<{ freelist_count: number }, []>("pragma freelist_count")
  return () => ((pageCount.get()?.page_count ?? 0) - (freePages.get()?.freelist_count ?? 0)) * pageSize
}

export function openStore(
  path: string,
  {
    allowSignup = true,
    maxUserBytes = DEFAULT_MAX_USER_BYTES,
    maxTotalBytes = DEFAULT_MAX_TOTAL_BYTES,
  }: StoreOptions = {},
): Store {
  const db = openDatabase(path)
  const occupiedBytes = createDiskGauge(db)
  // Un compte existant peut encore se compacter sur un relais plein : le journal garde l'ancien et le nouveau à la fois.
  const snapshotHeadroom = maxUserBytes > 0 ? Math.min(maxUserBytes, maxTotalBytes) : maxTotalBytes

  const findUser = db.query<UserRow, [string]>(
    "select secret_hash, log_id, used_bytes, file_bytes from users where id = ?",
  )
  const findDeleted = db.query<{ secret_hash: string }, [string]>(
    "select secret_hash from deleted_accounts where id = ?",
  )
  const insertUser = db.query(
    "insert into users (id, secret_hash, created_at, log_id, sponsored) values (?, ?, ?, ?, ?)",
  )
  const findSponsorship = db.query<{ sponsored: number }, [string]>("select sponsored from users where id = ?")
  const findLastSeq = db.query<{ last: number }, [string]>(
    "select coalesce(max(seq), 0) as last from log where user_id = ?",
  )
  const insertEntry = db.query("insert into log (user_id, seq, data, created_at) values (?, ?, ?, ?)")
  const addUsedBytes = db.query("update users set used_bytes = used_bytes + ? where id = ?")
  const readMeta = db.query<MetaRow, [string, number, number]>(
    "select seq, length(data) as size from log where user_id = ? and seq > ? order by seq limit ?",
  )
  const readEntries = db.query<LogEntry, [string, number, number]>(
    "select seq, data from log where user_id = ? and seq >= ? and seq <= ? order by seq",
  )
  const sizeThrough = db.query<{ size: number }, [string, number]>(
    "select coalesce(sum(length(data)), 0) as size from log where user_id = ? and seq <= ?",
  )
  const removeThrough = db.query("delete from log where user_id = ? and seq <= ?")
  const buryUser = db.query(
    "insert or replace into deleted_accounts (id, secret_hash, deleted_at) select id, secret_hash, ? from users where id = ?",
  )
  const removeUser = db.query("delete from users where id = ?")

  function lastSeqOf(userId: string): number {
    return findLastSeq.get(userId)?.last ?? 0
  }

  function check(userId: string, secretHash: string): AccessResult {
    const user = findUser.get(userId)
    if (user) return hashesMatch(user.secret_hash, secretHash) ? "ok" : "unauthorized"
    const deleted = findDeleted.get(userId)
    if (!deleted) return "unknown"
    return hashesMatch(deleted.secret_hash, secretHash) ? "deleted" : "unauthorized"
  }

  // A sponsored log cannot sponsor: whoever receives the key of a shared list gains no right to open logs.
  function canSponsor(sponsor: Credentials | null): boolean {
    if (!sponsor || check(sponsor.userId, sponsor.secretHash) !== "ok") return false
    return findSponsorship.get(sponsor.userId)?.sponsored === 0
  }

  function refuseAccess(userId: string, secretHash: string, sponsor: Credentials | null): WriteRefusal | null {
    const access = check(userId, secretHash)
    if (access === "unauthorized") return { kind: "unauthorized" }
    if (access === "deleted") return { kind: "account-deleted" }
    if (access === "unknown" && !allowSignup && !canSponsor(sponsor)) return { kind: "signup-closed" }
    return null
  }

  // Les appareils décident de compacter d'après la place du journal seul : celle des fichiers en est déjà retirée.
  function logShareOf(user: UserRow | null): number {
    return maxUserBytes > 0 ? Math.max(1, maxUserBytes - (user?.file_bytes ?? 0)) : maxUserBytes
  }

  function refuseSize(user: UserRow | null, addedBytes: number, snapshot: boolean): WriteRefusal | null {
    const userLimit = snapshot ? maxUserBytes * SNAPSHOT_QUOTA_FACTOR : maxUserBytes
    if (maxUserBytes > 0 && storedBytesOf(user) + addedBytes > userLimit) return { kind: "quota-exceeded" }
    const totalLimit = snapshot && user ? maxTotalBytes + snapshotHeadroom : maxTotalBytes
    if (maxTotalBytes > 0 && occupiedBytes() + addedBytes > totalLimit) return { kind: "server-full" }
    return null
  }

  function createUser(userId: string, secretHash: string, now: string): string {
    const logId = createLogId()
    insertUser.run(userId, secretHash, now, logId, allowSignup ? 0 : 1)
    return logId
  }

  const appendTransaction = db.transaction(
    (
      userId: string,
      secretHash: string,
      data: string,
      { snapshot = false, sponsor = null }: AppendOptions,
    ): AppendResult => {
      const user = findUser.get(userId)
      const refusal = refuseAccess(userId, secretHash, sponsor) ?? refuseSize(user, data.length, snapshot)
      if (refusal) return refusal
      const now = new Date().toISOString()
      const logId = user?.log_id ?? createUser(userId, secretHash, now)
      const seq = lastSeqOf(userId) + 1
      insertEntry.run(userId, seq, data, now)
      addUsedBytes.run(data.length, userId)
      return { kind: "ok", seq, logId }
    },
  )

  const compactTransaction = db.transaction((userId: string, through: number): CompactResult => {
    if (through >= lastSeqOf(userId)) return { kind: "out-of-range" }
    const freed = sizeThrough.get(userId, through)?.size ?? 0
    removeThrough.run(userId, through)
    addUsedBytes.run(-freed, userId)
    return { kind: "ok" }
  })

  const deleteUserTransaction = db.transaction((userId: string): void => {
    buryUser.run(new Date().toISOString(), userId)
    removeUser.run(userId)
  })

  return {
    append: (userId, secretHash, data, options = {}) => appendTransaction(userId, secretHash, data, options),
    check,
    read(userId, since, limit) {
      const meta = readMeta.all(userId, since, limit + 1)
      const chosen: MetaRow[] = []
      let total = 0
      for (const row of meta.slice(0, limit)) {
        if (chosen.length > 0 && total + row.size > MAX_PAGE_BYTES) break
        chosen.push(row)
        total += row.size
      }
      const first = chosen[0]
      const last = chosen.at(-1)
      if (!first || !last) return { entries: [], cursor: since, hasMore: false }
      return {
        entries: readEntries.all(userId, first.seq, last.seq),
        cursor: last.seq,
        hasMore: meta.length > chosen.length,
      }
    },
    status(userId) {
      const user = findUser.get(userId)
      return {
        logId: user?.log_id ?? null,
        lastSeq: lastSeqOf(userId),
        usedBytes: user?.used_bytes ?? 0,
        maxBytes: logShareOf(user),
      }
    },
    deleteThrough: (userId, through) => compactTransaction(userId, through),
    deleteUser: (userId) => deleteUserTransaction(userId),
    files: createFileStore(db, { maxUserBytes, maxTotalBytes, occupiedBytes }),
    close: () => db.close(),
  }
}
