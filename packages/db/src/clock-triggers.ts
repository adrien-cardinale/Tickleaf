import { DEFAULT_CLOCK, NEVER } from "@tickleaf/core"
import { getTableColumns, getTableName, sql } from "drizzle-orm"
import type { SQLiteTable } from "drizzle-orm/sqlite-core"
import type { Db } from "./client"
import { attachments, favoritePlaces, members, projects, sections, spaces, taskOverlays, tasks } from "./schema"

export type MergedField = { field: string; column: string }
type Trigger = { name: string; sql: string }

const CLOCKED_TABLES = [projects, sections, tasks, favoritePlaces, attachments, spaces, members, taskOverlays]
const BOOKKEEPING = new Set(["id", "createdAt", "updatedAt", "syncVersion", "spaceId", "clocks"])
const TRIGGER_PREFIX = "tickleaf_clocks_"

export const PERSONAL_FIELDS = ["reminderAt", "focusDate", "place"] as const

const personalFields: ReadonlySet<string> = new Set(PERSONAL_FIELDS)

export function mergedFields(table: SQLiteTable): MergedField[] {
  return Object.entries(getTableColumns(table))
    .filter(([field]) => !BOOKKEEPING.has(field))
    .map(([field, column]) => ({ field, column: column.name }))
}

function clockAt(row: "OLD" | "NEW", field: string): string {
  return `json_extract(${row}.clocks, '$."${field}"')`
}

function justAfter(timestamp: string): string {
  return `strftime('%Y-%m-%dT%H:%M:%fZ', ${timestamp}, '+0.001 seconds')`
}

function isLater(left: string, right: string): string {
  return `julianday(${left}) > julianday(${right})`
}

// On a shared task, the personal fields only mirror the overlay, which has its own clocks.
function changeOf(table: SQLiteTable, { field, column }: MergedField): string {
  const changed = `NEW.${column} IS NOT OLD.${column}`
  return table === tasks && personalFields.has(field) ? `(NEW.space_id IS NULL AND ${changed})` : changed
}

function nextClock(table: SQLiteTable, merged: MergedField): string {
  const given = clockAt("NEW", merged.field)
  const known = clockAt("OLD", merged.field)
  const previous = `coalesce(${known}, ${clockAt("OLD", DEFAULT_CLOCK)}, OLD.created_at)`
  return `CASE WHEN ${isLater(given, previous)} THEN ${given}
      WHEN NOT (${changeOf(table, merged)}) THEN ${known}
      WHEN ${isLater("NEW.updated_at", previous)} THEN NEW.updated_at
      ELSE ${justAfter(previous)} END`
}

// A null sync_version marks a local edit: the synchronization always sets one when it writes what it received.
function updateTrigger(table: SQLiteTable): Trigger {
  const tableName = getTableName(table)
  const name = `${TRIGGER_PREFIX}${tableName}`
  const fields = mergedFields(table)
  const clocks = fields.map((merged) => `'${merged.field}', ${nextClock(table, merged)}`).join(",\n      ")
  return {
    name,
    sql: `CREATE TRIGGER ${name} AFTER UPDATE ON ${tableName}
WHEN NEW.sync_version IS NULL AND (NEW.clocks IS NOT OLD.clocks
  OR ${fields.map((merged) => changeOf(table, merged)).join("\n  OR ")})
BEGIN
  UPDATE ${tableName} SET
    updated_at = CASE WHEN ${isLater("NEW.updated_at", "OLD.updated_at")} THEN NEW.updated_at
      ELSE ${justAfter("OLD.updated_at")} END,
    clocks = json_patch(OLD.clocks, json_object(
      ${clocks}))
  WHERE id = NEW.id;
END`,
  }
}

// Two devices can each create the overlay of one task: the fields left empty must not erase the other's choice.
// The passing sync_version keeps the update trigger from taking these clocks for an edit.
function overlayInsertTrigger(): Trigger {
  const tableName = getTableName(taskOverlays)
  const name = `${TRIGGER_PREFIX}${tableName}_insert`
  const clocks = mergedFields(taskOverlays).map(
    ({ field, column }) => `'${field}', CASE WHEN NEW.${column} IS NULL THEN '${NEVER}' ELSE NEW.updated_at END`,
  )
  return {
    name,
    sql: `CREATE TRIGGER ${name} AFTER INSERT ON ${tableName}
WHEN NEW.sync_version IS NULL AND NEW.clocks = '{}'
BEGIN
  UPDATE ${tableName} SET sync_version = 0, clocks = json_object(${clocks.join(", ")}) WHERE id = NEW.id;
  UPDATE ${tableName} SET sync_version = NULL WHERE id = NEW.id;
END`,
  }
}

const TRIGGERS: readonly Trigger[] = [...CLOCKED_TABLES.map(updateTrigger), overlayInsertTrigger()]

async function installedTriggers(db: Db): Promise<Map<string, string>> {
  const rows = await db.values<[string, string]>(
    sql`select name, sql from sqlite_master where type = 'trigger' and name like ${`${TRIGGER_PREFIX}%`}`,
  )
  return new Map(rows)
}

export async function dropClockTriggers(db: Db): Promise<void> {
  for (const name of (await installedTriggers(db)).keys()) await db.run(sql.raw(`DROP TRIGGER ${name}`))
}

// Installed on opening rather than by a migration: they follow the schema, and survive a table rebuild.
export async function installClockTriggers(db: Db): Promise<void> {
  const installed = await installedTriggers(db)
  const isCurrent = installed.size === TRIGGERS.length && TRIGGERS.every(({ name, sql }) => installed.get(name) === sql)
  if (isCurrent) return
  await db.transaction(async (tx) => {
    await dropClockTriggers(tx)
    for (const trigger of TRIGGERS) await tx.run(sql.raw(trigger.sql))
  })
}
