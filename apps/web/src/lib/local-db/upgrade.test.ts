import { expect, test } from "bun:test"
import { createProxyDb, type Db, MIGRATIONS, migrationStatements, runMigrations } from "@tickleaf/db"
import { sql } from "@tickleaf/db/orm"
import initSqlJs, { type Database } from "sql.js"
import { createApi } from "../../../../server/src/app"
import { openStore } from "../../../../server/src/store"
import { deriveVault } from "../crypto/envelope"
import { updateTask } from "../services/tasks"
import { type SyncConfig, synchronize } from "../sync/sync-client"
import { createMemoryDb, directAccess } from "../test-support/memory-db"
import { applyConnectionPragmas, createSqlJsExecutor } from "./sqljs-executor"

const CREATED = "2026-11-01T10:00:00.000Z"
const TASK_COUNT = 2_000
const COLUMNS =
  "id, title, due, recurrence, priority, project_id, position, completed_at, created_at, updated_at, deleted_at, sync_version"

// La base telle que la v0.9.0 la laisse sur un appareil : sans espaces, sans horloges par champ, sans déclencheurs.
async function openVersion090(): Promise<{ raw: Database; db: Db }> {
  const SQL = await initSqlJs()
  const raw = new SQL.Database()
  applyConnectionPragmas(raw)
  raw.run("create table __tickleaf_migrations (tag text primary key not null, applied_at text)")
  for (const migration of MIGRATIONS.filter(({ tag }) => tag < "0013")) {
    for (const statement of migrationStatements(migration)) raw.run(statement)
    raw.run("insert into __tickleaf_migrations values (?, ?)", [migration.tag, CREATED])
  }
  raw.run("insert into projects (id, name, position, created_at, updated_at, sync_version) values (?, ?, 0, ?, ?, 3)", [
    "maison",
    "Maison",
    CREATED,
    CREATED,
  ])
  for (let index = 0; index < TASK_COUNT; index += 1) {
    raw.run(`insert into tasks (${COLUMNS}) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [
      `t${index}`,
      `Tâche ${index} é😀`,
      "2026-12-01",
      index % 5 === 0 ? '{"unit":"week","interval":2}' : null,
      (index % 4) + 1,
      index % 2 === 0 ? "maison" : null,
      index,
      index % 3 === 0 ? CREATED : null,
      CREATED,
      CREATED,
      index % 7 === 0 ? CREATED : null,
      index % 11 === 0 ? null : 3,
    ])
  }
  return { raw, db: createProxyDb(createSqlJsExecutor(raw)) }
}

const allTasks = (raw: Database) => raw.exec(`select ${COLUMNS} from tasks order by id`)

test("la base d’un utilisateur de la v0.9.0 se met à jour sans rien changer, puis se synchronise", async () => {
  const { raw, db } = await openVersion090()
  const before = allTasks(raw)
  await runMigrations(db)
  await runMigrations(db)
  expect(allTasks(raw)).toEqual(before)

  await updateTask(db, "t1", { title: "Renommée" })
  const api = createApi({ store: openStore(":memory:") })
  const vault = await deriveVault(new Uint8Array(32).fill(9))
  const configFor = (device: Db): SyncConfig => ({
    serverUrl: "",
    vault,
    fetch: async (url, init) => api.request(url, init),
    access: directAccess(device),
  })
  const other = await createMemoryDb()
  await synchronize(configFor(db))
  await synchronize(configFor(other))
  const content = sql`select id, title, due, recurrence, priority, project_id, position, completed_at, deleted_at from tasks order by id`
  const received = await other.all(content)
  expect(received).toHaveLength(TASK_COUNT)
  expect(received).toEqual(await db.all(content))
}, 60_000)
