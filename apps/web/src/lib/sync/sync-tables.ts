import {
  attachments,
  type Db,
  favoritePlaces,
  members,
  mergedFields,
  PERSONAL_FIELDS,
  projects,
  sections,
  spaces,
  taskOverlays,
  tasks,
} from "@tickleaf/db"
import { and, count, eq, isNull, max, type SQL, type SQLiteColumn } from "@tickleaf/db/orm"
import { HELD_TABLES, isHeldKind, isNotHeld } from "../services/held-moves"

/** The space whose log is synchronized; null is the personal log. */
export type LogScope = string | null

export const PERSONAL_LOG = null

export const SYNC_TABLES = [
  { name: "projects", table: projects, holder: "any" },
  { name: "sections", table: sections, holder: "any" },
  { name: "tasks", table: tasks, holder: "any" },
  { name: "favoritePlaces", table: favoritePlaces, holder: "personal" },
  { name: "attachments", table: attachments, holder: "any" },
  { name: "spaces", table: spaces, holder: "personal" },
  { name: "members", table: members, holder: "space" },
  { name: "taskOverlays", table: taskOverlays, holder: "personal" },
] as const

export type SyncTableEntry = (typeof SYNC_TABLES)[number]
export type SyncTableName = SyncTableEntry["name"]

const HIDDEN_FIELDS: Partial<Record<SyncTableName, ReadonlySet<string>>> = {
  tasks: new Set(PERSONAL_FIELDS),
  attachments: new Set(["movedTo"]),
}

export function isHeldBy({ holder }: SyncTableEntry, scope: LogScope): boolean {
  return holder === "any" || (holder === "personal") === (scope === PERSONAL_LOG)
}

export function tablesOf(scope: LogScope): SyncTableEntry[] {
  return SYNC_TABLES.filter((entry) => isHeldBy(entry, scope))
}

/** Fields that travel in this log. What one person keeps to themselves stays out of the space. */
export function fieldsOf({ name, table }: SyncTableEntry, scope: LogScope): string[] {
  const fields = mergedFields(table).map(({ field }) => field)
  const hidden = scope === PERSONAL_LOG ? undefined : HIDDEN_FIELDS[name]
  return hidden ? fields.filter((field) => !hidden.has(field)) : fields
}

export function rowsOfLog({ table }: SyncTableEntry, scope: LogScope): SQL | undefined {
  if (!("spaceId" in table)) return undefined
  const column: SQLiteColumn = table.spaceId
  return scope === PERSONAL_LOG ? isNull(column) : eq(column, scope)
}

/** What waits to be sent in this log, without what is held back until a group has its copy. */
export function pendingRowsOf(entry: SyncTableEntry, scope: LogScope): SQL | undefined {
  const { name, table } = entry
  const mayGo = scope === PERSONAL_LOG && isHeldKind(name) ? isNotHeld(HELD_TABLES[name]) : undefined
  return and(isNull(table.syncVersion), rowsOfLog(entry, scope), mayGo)
}

export async function countPendingRows(db: Db, scope: LogScope = PERSONAL_LOG): Promise<number> {
  let total = 0
  for (const entry of tablesOf(scope)) {
    const [row] = await db.select({ pending: count() }).from(entry.table).where(pendingRowsOf(entry, scope))
    total += row?.pending ?? 0
  }
  return total
}

export async function markAllRowsPending(db: Db, scope: LogScope = PERSONAL_LOG): Promise<void> {
  for (const entry of tablesOf(scope)) {
    await db.update(entry.table).set({ syncVersion: null }).where(rowsOfLog(entry, scope))
  }
}

export async function latestUpdatedAt(db: Db): Promise<string | null> {
  let latest: string | null = null
  for (const { table } of SYNC_TABLES) {
    const [row] = await db.select({ value: max(table.updatedAt) }).from(table)
    const value = row?.value ?? null
    if (value !== null && (latest === null || value > latest)) latest = value
  }
  return latest
}
