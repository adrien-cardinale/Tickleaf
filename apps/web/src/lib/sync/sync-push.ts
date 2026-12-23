import type { Db } from "@tickleaf/db"
import { and, asc, gt, isNull } from "@tickleaf/db/orm"
import { stampAcceptedRow } from "./sync-apply"
import { isKnownLog, LogReplacedError, rememberLogId, restartFromLog } from "./sync-log-identity"
import type { SyncRun } from "./sync-run"
import { PAYLOAD_VERSION } from "./sync-schemas"
import { readSyncSettings, type SnapshotPlan, writeSyncSetting } from "./sync-settings"
import { SYNC_TABLES, type SyncTableEntry, type SyncTableName } from "./sync-tables"
import { type AcceptedEntry, appendToLog, type SyncConfig } from "./sync-transport"

const PUSH_BATCH_SIZE = 200

type RowScope = "pending" | "all"
type LastIds = Record<string, string>
type OutgoingRow = { id: string; updatedAt: string; syncVersion: number | null }
type RowBatch = { rows: Map<SyncTableEntry, OutgoingRow[]>; rowCount: number; lastIds: LastIds }
type BatchCursor = { scope: RowScope; exhausted: Set<SyncTableName>; lastIds: LastIds }

async function readRows(db: Db, { table }: SyncTableEntry, scope: RowScope, afterId: string, limit: number) {
  const inScope = scope === "pending" ? isNull(table.syncVersion) : undefined
  const rows: OutgoingRow[] = await db
    .select()
    .from(table)
    .where(and(inScope, gt(table.id, afterId)))
    .orderBy(asc(table.id))
    .limit(limit)
  return rows
}

async function readBatch(db: Db, cursor: BatchCursor, size: number): Promise<RowBatch | null> {
  const rowsByTable: RowBatch["rows"] = new Map()
  let rowCount = 0
  for (const entry of SYNC_TABLES) {
    const room = size - rowCount
    if (room <= 0) break
    if (cursor.exhausted.has(entry.name)) continue
    const rows = await readRows(db, entry, cursor.scope, cursor.lastIds[entry.name] ?? "", room)
    if (rows.length < room) cursor.exhausted.add(entry.name)
    const last = rows.at(-1)
    if (!last) continue
    cursor.lastIds[entry.name] = last.id
    rowsByTable.set(entry, rows)
    rowCount += rows.length
  }
  return rowCount > 0 ? { rows: rowsByTable, rowCount, lastIds: { ...cursor.lastIds } } : null
}

async function* readBatches(config: SyncConfig, scope: RowScope, startIds: LastIds = {}): AsyncGenerator<RowBatch> {
  const cursor: BatchCursor = { scope, exhausted: new Set(), lastIds: { ...startIds } }
  const size = config.pushBatchSize ?? PUSH_BATCH_SIZE
  for (;;) {
    const batch = await config.access((db) => readBatch(db, cursor, size))
    if (!batch) return
    yield batch
  }
}

function withoutSyncVersion({ syncVersion: _, ...row }: OutgoingRow) {
  return row
}

function serializeBatch(batch: RowBatch): string {
  const payload: Record<string, unknown> = { v: PAYLOAD_VERSION }
  for (const [entry, rows] of batch.rows) payload[entry.name] = rows.map(withoutSyncVersion)
  return JSON.stringify(payload)
}

async function stampPendingRows(db: Db, batch: RowBatch, seq: number): Promise<number> {
  let stamped = 0
  for (const [entry, rows] of batch.rows) {
    for (const row of rows.filter(({ syncVersion }) => syncVersion === null)) {
      await stampAcceptedRow(db, entry, row, seq)
      stamped += 1
    }
  }
  return stamped
}

type RecordedBatch = { pushed: number; contiguous: boolean }

async function recordAcceptedBatch(
  db: Db,
  batch: RowBatch,
  { seq, logId }: AcceptedEntry,
  snapshot: SnapshotPlan | null,
): Promise<RecordedBatch | null> {
  const known = await readSyncSettings(db)
  if (!isKnownLog(known.logId, logId)) {
    await restartFromLog(db, logId)
    return null
  }
  await rememberLogId(db, logId)
  if (snapshot) {
    await writeSyncSetting(db, "compaction", JSON.stringify({ through: snapshot.through, lastIds: batch.lastIds }))
  }
  const contiguous = seq === known.cursor + 1
  if (contiguous) await writeSyncSetting(db, "cursor", seq)
  return { pushed: await stampPendingRows(db, batch, seq), contiguous }
}

async function sendBatch(run: SyncRun, batch: RowBatch, snapshot: SnapshotPlan | null): Promise<void> {
  const accepted = await appendToLog(run.config, serializeBatch(batch), snapshot !== null)
  const recorded = await run.config.access((db) =>
    db.transaction((tx) => recordAcceptedBatch(tx, batch, accepted, snapshot)),
  )
  if (!recorded) throw new LogReplacedError()
  run.report.pushed += recorded.pushed
  if (recorded.contiguous) run.report.cursor = accepted.seq
  else run.missedChanges = true
}

export async function sendPendingRows(run: SyncRun): Promise<void> {
  for await (const batch of readBatches(run.config, "pending")) await sendBatch(run, batch, null)
}

export async function sendSnapshot(run: SyncRun, plan: SnapshotPlan): Promise<void> {
  for await (const batch of readBatches(run.config, "all", plan.lastIds)) await sendBatch(run, batch, plan)
}

const BASE64_GROWTH = 4 / 3

export async function estimateSnapshotBytes(config: SyncConfig): Promise<number> {
  const encoder = new TextEncoder()
  let bytes = 0
  for await (const batch of readBatches(config, "all")) bytes += encoder.encode(serializeBatch(batch)).length
  return bytes * BASE64_GROWTH
}
