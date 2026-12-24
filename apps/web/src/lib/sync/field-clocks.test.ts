import { beforeEach, describe, expect, test } from "bun:test"
import { clockOf, DEFAULT_CLOCK, NEVER } from "@tickleaf/core"
import { createProxyDb, type Db, MIGRATIONS, runMigrations, taskOverlays, tasks } from "@tickleaf/db"
import { eq, sql } from "@tickleaf/db/orm"
import initSqlJs from "sql.js"
import { createSqlJsExecutor } from "../local-db/sqljs-executor"
import { createProject, renameProject } from "../services/projects"
import { createTask, deleteTask, restoreTask, updateTask } from "../services/tasks"
import { createMemoryDb } from "../test-support/memory-db"
import { legacyClock } from "./sync-apply"

const T0 = "2026-01-01T08:00:00.000Z"
const T1 = "2026-01-02T08:00:00.000Z"
const T2 = "2026-01-03T08:00:00.000Z"

let db: Db

beforeEach(async () => {
  db = await createMemoryDb()
})

async function insertTask(changes: Partial<typeof tasks.$inferInsert> = {}): Promise<string> {
  await db.insert(tasks).values({ id: "t", title: "Pain", createdAt: T0, updatedAt: T0, ...changes })
  return "t"
}

async function readTask(id = "t") {
  const [row] = await db.select().from(tasks).where(eq(tasks.id, id))
  if (!row) throw new Error("tâche absente")
  return row
}

async function setTask(changes: Partial<typeof tasks.$inferInsert>): Promise<void> {
  await db.update(tasks).set(changes).where(eq(tasks.id, "t"))
}

describe("horloges par champ", () => {
  test("chaque champ garde l'heure de sa dernière modification", async () => {
    await insertTask()
    await setTask({ title: "Pain complet", updatedAt: T1, syncVersion: null })
    await setTask({ priority: 1, updatedAt: T2, syncVersion: null })
    const row = await readTask()
    expect(row.clocks).toEqual({ title: T1, priority: T2 })
    expect(clockOf(row, "description")).toBe(T0)
  })

  test("réécrire la même valeur ne compte pas comme une modification", async () => {
    await insertTask({ labels: ["courses"] })
    await setTask({ title: "Pain", labels: ["courses"], updatedAt: T1, syncVersion: null })
    expect((await readTask()).clocks).toEqual({})
  })

  test("les services les tiennent à jour sans s'en occuper", async () => {
    const project = await createProject(db, "Maison")
    await renameProject(db, project.id, "Chalet")
    const task = await createTask(db, { title: "Ranger", due: null, projectId: project.id })
    await updateTask(db, task.id, { priority: 2 })
    await deleteTask(db, task.id)
    const row = await readTask(task.id)
    expect(Object.keys(row.clocks).sort()).toEqual(["deletedAt", "priority"])
    expect(row.clocks.deletedAt).toBe(row.updatedAt)
    const before = row.clocks.deletedAt ?? ""
    await restoreTask(db, { ...task, title: "Ranger" })
    const restored = await readTask(task.id)
    expect((restored.clocks.deletedAt ?? "") > before).toBe(true)
    expect(Object.keys(restored.clocks).sort()).toEqual(["deletedAt", "priority"])
  })

  test("une horloge en retard passe quand même devant l'ancienne", async () => {
    await insertTask({ updatedAt: T2, clocks: { title: T2 } })
    await setTask({ title: "Baguette", updatedAt: T1, syncVersion: null })
    const row = await readTask()
    expect(row.clocks.title).toBe("2026-01-03T08:00:00.001Z")
    expect(row.updatedAt).toBe("2026-01-03T08:00:00.001Z")
  })

  test("la milliseconde ajoutée est exacte sur toute une minute", async () => {
    await insertTask()
    for (let ms = 0; ms < 60_000; ms += 37) {
      const previous = new Date(Date.parse(T2) + ms)
      const expected = new Date(previous.getTime() + 1).toISOString()
      const [row] = await db.values<[string]>(
        sql`select strftime('%Y-%m-%dT%H:%M:%fZ', ${previous.toISOString()}, '+0.001 seconds')`,
      )
      if (row?.[0] !== expected) throw new Error(`${row?.[0]} au lieu de ${expected}`)
    }
  })

  test("une mise à jour qui donne des horloges peut les avancer, jamais les reculer", async () => {
    await insertTask({ updatedAt: T1, clocks: { title: T1 } })
    await setTask({ title: "Baguette", clocks: { title: T0, priority: T2 }, updatedAt: T0, syncVersion: null })
    const { clocks } = await readTask()
    expect(clocks).toEqual({ title: "2026-01-02T08:00:00.001Z", priority: T2 })
  })

  test("changer d'espace ou marquer à renvoyer n'est pas une modification", async () => {
    await insertTask({ updatedAt: T1, syncVersion: 4, clocks: { title: T1 } })
    await setTask({ spaceId: "a".repeat(32), syncVersion: null })
    expect(await readTask()).toMatchObject({ updatedAt: T1, clocks: { title: T1 }, syncVersion: null })
  })

  test("les champs personnels d'une tâche partagée n'ont pas d'horloge sur la tâche", async () => {
    await insertTask({ spaceId: "a".repeat(32) })
    await setTask({ title: "Baguette", reminderAt: T2, focusDate: "2026-01-03", updatedAt: T1, syncVersion: null })
    expect((await readTask()).clocks).toEqual({ title: T1 })
  })

  test("créer un réglage personnel ne se prononce que sur les champs remplis", async () => {
    await db.insert(taskOverlays).values({ id: "t", reminderAt: T2, createdAt: T1, updatedAt: T1 })
    const [overlay] = await db.select().from(taskOverlays)
    expect(overlay?.clocks).toEqual({ reminderAt: T1, focusDate: NEVER, place: NEVER, deletedAt: NEVER })
  })
})

describe("ouverture d'une base", () => {
  test("date les lignes existantes de leur dernière modification, sans les renvoyer", async () => {
    const SQL = await initSqlJs()
    const old = createProxyDb(createSqlJsExecutor(new SQL.Database()))
    for (const { sql: text } of MIGRATIONS.slice(0, 13)) {
      for (const statement of text.split("--> statement-breakpoint")) await old.run(sql.raw(statement))
    }
    await old.run(sql`create table __tickleaf_migrations (tag text primary key not null, applied_at text)`)
    for (const { tag } of MIGRATIONS.slice(0, 13)) {
      await old.run(sql`insert into __tickleaf_migrations values (${tag}, '')`)
    }
    const columns = sql.raw("(id, title, created_at, updated_at, sync_version)")
    await old.run(
      sql`insert into tasks ${columns} values ('modifiée', 'A', ${T0}, ${T1}, 7), ('neuve', 'B', ${T0}, ${T0}, null)`,
    )
    await runMigrations(old)
    const rows = await old.select().from(tasks).orderBy(tasks.id)
    expect(rows).toMatchObject([
      { id: "modifiée", clocks: { [DEFAULT_CLOCK]: legacyClock(T1, 7), labels: NEVER }, updatedAt: T1, syncVersion: 7 },
      { id: "neuve", clocks: { [DEFAULT_CLOCK]: legacyClock(T0, 0) }, updatedAt: T0, syncVersion: null },
    ])
    await old.update(tasks).set({ title: "C", updatedAt: T2, syncVersion: null }).where(eq(tasks.id, "modifiée"))
    const [edited] = await old.select().from(tasks).orderBy(tasks.id)
    expect(edited?.clocks).toEqual({ ...rows[0]?.clocks, title: T2 })
  })

  test("ne réinstalle rien quand les déclencheurs sont à jour, et les répare sinon", async () => {
    const triggers = () => db.values(sql`select name, sql from sqlite_master where type = 'trigger' order by name`)
    const installed = await triggers()
    expect(installed).toHaveLength(9)
    const [before] = await db.values(sql`pragma schema_version`)
    await runMigrations(db)
    expect((await db.values(sql`pragma schema_version`))[0]).toEqual(before)
    await db.run(sql`drop trigger tickleaf_clocks_tasks`)
    await runMigrations(db)
    expect(await triggers()).toEqual(installed)
  })
})
