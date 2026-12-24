import type { Db } from "@tickleaf/db"
import { and, asc, gt } from "@tickleaf/db/orm"
import { releaseHeldMoves, stopAwaiting, withoutHeldDeletions } from "../services/held-moves"
import { stampAcceptedRow } from "./sync-apply"
import { isKnownLog, LogReplacedError, rememberLogId, restartFromLog } from "./sync-log-identity"
import { type MergeableRow, pickFields } from "./sync-merge"
import type { SyncRun } from "./sync-run"
import { OLDEST_READER_VERSION, PAYLOAD_VERSION } from "./sync-schemas"
import { readSyncSettings, type SnapshotPlan, writeSyncSetting } from "./sync-settings"
import {
  fieldsOf,
  type LogScope,
  PERSONAL_LOG,
  pendingRowsOf,
  rowsOfLog,
  type SyncTableEntry,
  type SyncTableName,
  tablesOf,
} from "./sync-tables"
import { type AcceptedEntry, appendToLog } from "./sync-transport"

const PUSH_BATCH_SIZE = 200
const PUSH_BATCH_BYTES = 2 * 1024 * 1024
// The relay takes 8 MiB of base64, which leaves 6 MiB for the encrypted text, its header and the payload keys.
const MAX_ROW_BYTES = 6 * 1024 * 1024 - 1024

type RowScope = "pending" | "all"
type LastIds = Record<string, string>
type StoredRow = MergeableRow & { syncVersion: number | null }
type OutgoingRow = { entry: SyncTableEntry; row: StoredRow; text: string }
type RowBatch = { rows: OutgoingRow[]; oversized: string[]; lastIds: LastIds }
type BatchLimits = { rows: number; bytes: number }
type BatchCursor = { log: LogScope; scope: RowScope; exhausted: Set<SyncTableName>; lastIds: LastIds }

const encoder = new TextEncoder()

function byteLength(text: string): number {
  return encoder.encode(text).length
}

async function readRows(db: Db, entry: SyncTableEntry, { log, scope, lastIds }: BatchCursor, limit: number) {
  const { table } = entry
  const inScope = scope === "pending" ? pendingRowsOf(entry, log) : rowsOfLog(entry, log)
  const rows: StoredRow[] = await db
    .select()
    .from(table)
    .where(and(inScope, gt(table.id, lastIds[entry.name] ?? "")))
    .orderBy(asc(table.id))
    .limit(limit)
  return log === PERSONAL_LOG && scope === "all" ? withoutHeldDeletions(db, rows) : rows
}

function serializeRow(entry: SyncTableEntry, row: StoredRow, log: LogScope): string {
  return JSON.stringify(pickFields(row, fieldsOf(entry, log)))
}

type BatchDraft = { rows: OutgoingRow[]; bytes: number; oversized: string[] }

/** Adds the next rows of a table; true once the batch is full. */
async function fillFromTable(
  db: Db,
  entry: SyncTableEntry,
  cursor: BatchCursor,
  limits: BatchLimits,
  draft: BatchDraft,
): Promise<boolean> {
  while (!cursor.exhausted.has(entry.name)) {
    const room = limits.rows - draft.rows.length
    if (room <= 0) return true
    const rows = await readRows(db, entry, cursor, room)
    for (const row of rows) {
      const text = serializeRow(entry, row, cursor.log)
      const size = byteLength(text)
      const fits = size <= MAX_ROW_BYTES
      if (fits && draft.rows.length > 0 && draft.bytes + size > limits.bytes) return true
      cursor.lastIds[entry.name] = row.id
      if (!fits) draft.oversized.push(row.id)
      else {
        draft.rows.push({ entry, row, text })
        draft.bytes += size
      }
    }
    if (rows.length < room) cursor.exhausted.add(entry.name)
  }
  return false
}

async function readBatch(db: Db, cursor: BatchCursor, limits: BatchLimits): Promise<RowBatch | null> {
  const draft: BatchDraft = { rows: [], bytes: 0, oversized: [] }
  for (const entry of tablesOf(cursor.log)) {
    if (await fillFromTable(db, entry, cursor, limits, draft)) break
  }
  if (draft.rows.length === 0 && draft.oversized.length === 0) return null
  return { rows: draft.rows, oversized: draft.oversized, lastIds: { ...cursor.lastIds } }
}

async function* readBatches({ config, scope: log }: SyncRun, scope: RowScope, startIds: LastIds = {}) {
  const cursor: BatchCursor = { log, scope, exhausted: new Set(), lastIds: { ...startIds } }
  const limits = { rows: config.pushBatchSize ?? PUSH_BATCH_SIZE, bytes: config.pushBatchBytes ?? PUSH_BATCH_BYTES }
  for (;;) {
    const batch = await config.access((db) => readBatch(db, cursor, limits))
    if (!batch) return
    yield batch
  }
}

function serializeBatch({ rows }: RowBatch): string {
  const names = [...new Set(rows.map(({ entry }) => entry.name))]
  const tables = names.map((name) => {
    const texts = rows.filter(({ entry }) => entry.name === name).map(({ text }) => text)
    return `,"${name}":[${texts.join(",")}]`
  })
  return `{"v":${PAYLOAD_VERSION},"compatibleFrom":${OLDEST_READER_VERSION}${tables.join("")}}`
}

async function stampPendingRows(db: Db, batch: RowBatch, seq: number, log: LogScope): Promise<number> {
  const pending = batch.rows.filter(({ row }) => row.syncVersion === null)
  for (const { entry, row } of pending) await stampAcceptedRow(db, entry, row, seq, log)
  return pending.length
}

type RecordedBatch = { pushed: number; contiguous: boolean }

async function recordAcceptedBatch(
  db: Db,
  log: LogScope,
  batch: RowBatch,
  { seq, logId }: AcceptedEntry,
  snapshot: SnapshotPlan | null,
): Promise<RecordedBatch | null> {
  const known = await readSyncSettings(db, log)
  if (!isKnownLog(known.logId, logId)) {
    await restartFromLog(db, logId, log)
    return null
  }
  await rememberLogId(db, logId, log)
  if (snapshot) {
    const plan: SnapshotPlan = { through: snapshot.through, lastIds: batch.lastIds }
    await writeSyncSetting(db, "compaction", JSON.stringify(plan), log)
  }
  const contiguous = seq === known.cursor + 1
  if (contiguous) await writeSyncSetting(db, "cursor", seq, log)
  const pushed = await stampPendingRows(db, batch, seq, log)
  if (log !== PERSONAL_LOG) await releaseHeldMoves(db)
  return { pushed, contiguous }
}

async function sendBatch(run: SyncRun, batch: RowBatch, snapshot: SnapshotPlan | null): Promise<void> {
  const accepted = await appendToLog(run.config, serializeBatch(batch), snapshot !== null)
  const recorded = await run.config.access((db) =>
    db.transaction((tx) => recordAcceptedBatch(tx, run.scope, batch, accepted, snapshot)),
  )
  if (!recorded) throw new LogReplacedError()
  run.report.pushed += recorded.pushed
  run.report.attachments += batch.rows.filter(({ entry }) => entry.name === "attachments").length
  if (recorded.contiguous) run.report.cursor = accepted.seq
  else run.missedChanges = true
}

export async function sendPendingRows(run: SyncRun): Promise<void> {
  const { access } = run.config
  run.oversized = 0
  if (run.scope === PERSONAL_LOG) await access(releaseHeldMoves)
  for await (const batch of readBatches(run, "pending")) {
    run.oversized += batch.oversized.length
    if (run.scope !== PERSONAL_LOG && batch.oversized.length > 0)
      await access((db) => stopAwaiting(db, batch.oversized))
    if (batch.rows.length > 0) await sendBatch(run, batch, null)
  }
}

export async function sendSnapshot(run: SyncRun, plan: SnapshotPlan): Promise<void> {
  for await (const batch of readBatches(run, "all", plan.lastIds)) {
    if (batch.rows.length > 0) await sendBatch(run, batch, plan)
  }
}

const BASE64_GROWTH = 4 / 3

/** Infinite when a row fits in no entry: a snapshot without it would lose its last accepted version. */
export async function estimateSnapshotBytes(run: SyncRun): Promise<number> {
  let bytes = 0
  for await (const batch of readBatches(run, "all")) {
    if (batch.oversized.length > 0) return Number.POSITIVE_INFINITY
    for (const { text } of batch.rows) bytes += byteLength(text)
  }
  return bytes * BASE64_GROWTH
}
