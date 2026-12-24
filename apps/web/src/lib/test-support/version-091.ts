import { createProxyDb, type Db, MIGRATIONS, mergedFields, migrationStatements } from "@tickleaf/db"
import { sql } from "@tickleaf/db/orm"
import initSqlJs, { type Database } from "sql.js"
import { applyConnectionPragmas, createSqlJsExecutor } from "../local-db/sqljs-executor"
import { SYNC_TABLES, type SyncTableEntry } from "../sync/sync-tables"

/** The last migration of the 0.9 versions: no groups, no clock per field, no triggers. */
const LAST_MIGRATION = "0012_focus-date"

type StoredValue = string | number | null
export type StoredRow = Record<string, StoredValue>

/** The database as 0.9.1 creates it, opened again when `bytes` are given. */
export async function openVersion091(bytes?: Uint8Array): Promise<{ raw: Database; db: Db }> {
  const SQL = await initSqlJs()
  const raw = new SQL.Database(bytes)
  applyConnectionPragmas(raw)
  if (bytes === undefined) {
    raw.run("create table __tickleaf_migrations (tag text primary key not null, applied_at text)")
    for (const migration of MIGRATIONS.filter(({ tag }) => tag <= LAST_MIGRATION)) {
      for (const statement of migrationStatements(migration)) raw.run(statement)
      raw.run("insert into __tickleaf_migrations values (?, '')", [migration.tag])
    }
  }
  return { raw, db: createProxyDb(createSqlJsExecutor(raw)) }
}

export function insertRow(raw: Database, table: string, row: StoredRow): void {
  const columns = Object.keys(row)
  raw.run(
    `insert into ${table} (${columns.join(", ")}) values (${columns.map(() => "?").join(", ")})`,
    Object.values(row),
  )
}

/** The columns that 0.9.1 gives to a table; none when it does not have the table. */
export async function columnsOf(db: Db, table: string): Promise<string[]> {
  return (await db.values<[string]>(sql`select name from pragma_table_info(${table})`)).map(([name]) => name)
}

const JSON_COLUMNS = new Set(["recurrence", "place"])
const ROW_COLUMNS = { id: "id", created_at: "createdAt", updated_at: "updatedAt" }

async function rowsToSend(db: Db, name: string, { table }: SyncTableEntry): Promise<Record<string, unknown>[]> {
  const fields = new Map([
    ...Object.entries(ROW_COLUMNS),
    ...mergedFields(table).map(({ field, column }) => [column, field] as const),
  ])
  const columns = (await columnsOf(db, name)).filter((column) => fields.has(column))
  const rows = await db.values<StoredValue[]>(sql.raw(`select ${columns.join(", ")} from ${name} order by id`))
  return rows.map((row) =>
    Object.fromEntries(
      columns.map((column, index) => {
        const value = row[index] ?? null
        const isJson = JSON_COLUMNS.has(column) && typeof value === "string"
        return [fields.get(column) ?? column, isJson ? JSON.parse(value) : value]
      }),
    ),
  )
}

const TABLE_NAMES = { projects: "projects", sections: "sections", tasks: "tasks", favoritePlaces: "favorite_places" }

export function tableNameIn091(entry: SyncTableEntry): string | undefined {
  return (TABLE_NAMES as Partial<Record<string, string>>)[entry.name]
}

/** What 0.9.1 writes in the log for all its rows, in one entry. */
export async function payloadOf091(db: Db): Promise<Record<string, unknown>> {
  const payload: Record<string, unknown> = { v: 11 }
  for (const entry of SYNC_TABLES) {
    const name = tableNameIn091(entry)
    if (name) payload[entry.name] = await rowsToSend(db, name, entry)
  }
  return payload
}
