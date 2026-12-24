import { clockOf, DEFAULT_CLOCK, type ImportSource, isIsoDate } from "@tickleaf/core"
import { type Db, type PERSONAL_FIELDS, type TaskRow, taskOverlays, tasks } from "@tickleaf/db"
import { and, eq, isNotNull, isNull } from "@tickleaf/db/orm"
import { observeUpdate, touched } from "../services/clock"
import { type MergeableRow, mergeRows, pickFields } from "./sync-merge"
import { type DatedRow, justAfter, latestOf, moveOwnReminder } from "./sync-reminders"
import { CLOCKS_VERSION, type SyncPayload } from "./sync-schemas"
import {
  fieldsOf,
  type LogScope,
  PERSONAL_LOG,
  rowsOfLog,
  SYNC_TABLES,
  type SyncTableEntry,
  type SyncTableName,
  tablesOf,
} from "./sync-tables"

export type LocalVersion = { updatedAt: string; syncVersion: number | null }
export type StampedRow = { id: string; updatedAt: string }
export type AppliedEntry = {
  applied: number
  /** Rows left aside because their id already belongs to another log. */
  ignored: number
}

type LocalRow = MergeableRow & { syncVersion: number | null; spaceId?: string | null }
type RowOutcome = "applied" | "unchanged" | "ignored"

// Same limit on every device, whatever its clock. Past the year 9999, no version reads the dates that would follow.
const LATEST_CLOCK = Date.parse("9000-01-01T00:00:00.000Z")
const LATEST_DAY = "9000-01-01"

// Merging copies derives the clocks of a row from these.
function sourceDates(source: ImportSource | null | undefined): (string | null | undefined)[] {
  if (!source) return []
  const { importedAt, createdAt, updatedAt, fullReadAt, mergedSince, settled = {} } = source
  const settledAt = Object.values(settled).flatMap(({ clock, editedAt }) => [clock, editedAt])
  return [importedAt, createdAt, updatedAt, fullReadAt, mergedSince, ...settledAt]
}

// Reminders follow the due date, in the personal log too, and the screens can't show a day that does not exist.
function isUnusableDay(due: unknown): boolean {
  return typeof due === "string" && !(isIsoDate(due) && due < LATEST_DAY)
}

// Anyone in a space can send such dates: the row is dropped rather than letting it freeze its fields for all.
function isAbsurd({ createdAt, updatedAt, clocks, due, source }: MergeableRow): boolean {
  const dates = [createdAt, updatedAt, ...Object.values(clocks), ...sourceDates(source as ImportSource | null)]
  return isUnusableDay(due) || dates.some((date) => Date.parse(date ?? "") >= LATEST_CLOCK)
}

/** Row-level rule of the versions without field clocks. Nothing uses it any more: see mergeRows. */
export function keepsLocal(local: LocalVersion, incoming: { updatedAt: string }, seq: number): boolean {
  if (local.syncVersion === seq) return true
  const localTime = Date.parse(local.updatedAt)
  const incomingTime = Date.parse(incoming.updatedAt)
  if (localTime !== incomingTime) return localTime > incomingTime
  return local.syncVersion !== null && local.syncVersion > seq
}

async function findLocal(db: Db, { table }: SyncTableEntry, id: string): Promise<LocalRow | undefined> {
  const rows: LocalRow[] = await db.select().from(table).where(eq(table.id, id))
  return rows[0]
}

function belongsElsewhere(entry: SyncTableEntry, local: LocalRow, scope: LogScope): boolean {
  return "spaceId" in entry.table && (local.spaceId ?? PERSONAL_LOG) !== scope
}

// Nine decimals of a second in all: with more, engines misread the milliseconds.
const LAST_LEGACY_SEQ = 999_999

/**
 * Before the clocks, the newest row won as a whole, and of two rows of the same instant, the later one in the log. The
 * place in the log goes after the milliseconds, where only a tie reads it: it is the same for every device. The rows
 * that were already here get the same clock from the migration 0014.
 */
export function legacyClock(updatedAt: string, seq: number): string {
  const place = String(Math.min(seq, LAST_LEGACY_SEQ)).padStart(6, "0")
  return new Date(updatedAt).toISOString().replace("Z", `${place}Z`)
}

function withLegacyClock(row: MergeableRow, version: number, seq: number): MergeableRow {
  if (version >= CLOCKS_VERSION) return row
  return { ...row, clocks: { ...row.clocks, [DEFAULT_CLOCK]: legacyClock(row.updatedAt, seq) } }
}

// One person can clear the time while another moves the time zone. The correction is an edit like any other,
// dated from its causes so that every device writes the same one.
function repairTimeZone(row: MergeableRow): MergeableRow | null {
  if (row.dueTime !== null || row.dueTimeZone === null || row.dueTimeZone === undefined) return null
  const clock = justAfter(latestOf(clockOf(row, "dueTime"), clockOf(row, "dueTimeZone")))
  return {
    ...row,
    dueTimeZone: null,
    updatedAt: latestOf(row.updatedAt, clock),
    clocks: { ...row.clocks, dueTimeZone: clock },
  }
}

async function overlayOf(db: Db, taskId: string) {
  const [overlay] = await db.select().from(taskOverlays).where(eq(taskOverlays.id, taskId))
  const visible = overlay?.deletedAt === null ? overlay : undefined
  return {
    reminderAt: visible?.reminderAt ?? null,
    focusDate: visible?.focusDate ?? null,
    place: visible?.place ?? null,
  } satisfies Record<(typeof PERSONAL_FIELDS)[number], unknown>
}

export async function showOverlay(db: Db, taskId: string): Promise<void> {
  await db
    .update(tasks)
    .set(await overlayOf(db, taskId))
    .where(and(eq(tasks.id, taskId), isNotNull(tasks.spaceId)))
}

async function insertRow(db: Db, entry: SyncTableEntry, row: MergeableRow, seq: number, scope: LogScope) {
  const values = {
    ...row,
    ...(entry.name === "tasks" && scope !== PERSONAL_LOG ? await overlayOf(db, row.id) : {}),
    ...("spaceId" in entry.table ? { spaceId: scope } : {}),
    syncVersion: seq,
  }
  await db.insert(entry.table).values(values as unknown as (typeof entry.table)["$inferInsert"])
}

async function updateRow(db: Db, { table }: SyncTableEntry, { id, ...row }: MergeableRow, seq: number): Promise<void> {
  await db
    .update(table)
    .set({ ...row, syncVersion: seq })
    .where(eq(table.id, id))
}

// Written apart from the values: an update that leaves a null sync_version counts as a local edit.
async function markPending(db: Db, { table }: SyncTableEntry, id: string): Promise<void> {
  await db.update(table).set({ syncVersion: null }).where(eq(table.id, id))
}

async function applyRow(
  db: Db,
  entry: SyncTableEntry,
  received: MergeableRow,
  seq: number,
  scope: LogScope,
): Promise<RowOutcome> {
  const fields = fieldsOf(entry, scope)
  const incoming = pickFields(received, fields)
  const local = await findLocal(db, entry, incoming.id)
  if (local && belongsElsewhere(entry, local, scope)) return "ignored"
  const wasPending = local !== undefined && local.syncVersion === null
  const merge = local
    ? mergeRows(local, incoming, fields)
    : { row: incoming, changed: true, learned: true, covered: true }
  if (!merge.learned && !(wasPending && merge.covered)) return "unchanged"
  const repaired = entry.name === "tasks" ? repairTimeZone(merge.row) : null
  const row = repaired ?? merge.row
  if (local) await updateRow(db, entry, row, seq)
  else await insertRow(db, entry, row, seq, scope)
  if (repaired !== null || (wasPending && !merge.covered)) await markPending(db, entry, row.id)
  const isShared = entry.name === "tasks" && scope !== PERSONAL_LOG
  const isReminderMoved =
    isShared &&
    local !== undefined &&
    (await moveOwnReminder(db, local as unknown as TaskRow, row as unknown as DatedRow))
  if (isReminderMoved || entry.name === "taskOverlays") await showOverlay(db, row.id)
  return merge.changed ? "applied" : "unchanged"
}

/**
 * Writes a row that this device brings into a log itself, although another one may bring the same: merged with the one
 * that is there, field by field, then sent.
 */
export async function bringRow(
  db: Db,
  name: SyncTableName,
  brought: MergeableRow,
  scope: LogScope = PERSONAL_LOG,
): Promise<void> {
  const entry = SYNC_TABLES.find((candidate) => candidate.name === name)
  if (!entry) return
  const fields = fieldsOf(entry, scope)
  const incoming = pickFields(brought, fields)
  const local = await findLocal(db, entry, incoming.id)
  if (!local) await insertRow(db, entry, incoming, 0, scope)
  else {
    if (belongsElsewhere(entry, local, scope)) return
    const { row, learned } = mergeRows(local, incoming, fields)
    if (!learned) return
    // A new date: the version being sent right now must not pass for this one.
    await updateRow(db, entry, { ...row, updatedAt: touched().updatedAt }, 0)
  }
  await markPending(db, entry, incoming.id)
}

export async function applyEntry(
  db: Db,
  payload: SyncPayload,
  seq: number,
  scope: LogScope = PERSONAL_LOG,
): Promise<AppliedEntry> {
  const result: AppliedEntry = { applied: 0, ignored: 0 }
  for (const entry of tablesOf(scope)) {
    for (const row of payload[entry.name]) {
      if (scope !== PERSONAL_LOG && isAbsurd(row)) continue
      observeUpdate(row.updatedAt)
      const outcome = await applyRow(db, entry, withLegacyClock(row, payload.v, seq), seq, scope)
      if (outcome === "applied") result.applied += 1
      if (outcome === "ignored") result.ignored += 1
    }
  }
  return result
}

export async function applyPayload(
  db: Db,
  payload: SyncPayload,
  seq: number,
  scope: LogScope = PERSONAL_LOG,
): Promise<number> {
  return (await applyEntry(db, payload, seq, scope)).applied
}

// The space is checked again: a key rotation may have moved the row to a new log while it was being sent.
export async function stampAcceptedRow(
  db: Db,
  entry: SyncTableEntry,
  row: StampedRow,
  seq: number,
  scope: LogScope = PERSONAL_LOG,
): Promise<void> {
  const { table } = entry
  await db
    .update(table)
    .set({ syncVersion: seq })
    .where(
      and(eq(table.id, row.id), eq(table.updatedAt, row.updatedAt), isNull(table.syncVersion), rowsOfLog(entry, scope)),
    )
}
