import { type Db, favoritePlaces, projects, sections, tasks } from "@tickleaf/db"
import { eq, sql } from "@tickleaf/db/orm"
import { observeUpdate } from "../services/clock"
import type {
  FavoritePlaceRowPayload,
  ProjectRowPayload,
  SectionRowPayload,
  SyncPayload,
  TaskRowPayload,
} from "./sync-schemas"
import type { SyncTableEntry } from "./sync-tables"

export type LocalVersion = { updatedAt: string; syncVersion: number | null }
export type StampedRow = { id: string; updatedAt: string }

export function keepsLocal(local: LocalVersion, incoming: { updatedAt: string }, seq: number): boolean {
  if (local.syncVersion === seq) return true
  const localTime = Date.parse(local.updatedAt)
  const incomingTime = Date.parse(incoming.updatedAt)
  if (localTime !== incomingTime) return localTime > incomingTime
  return local.syncVersion !== null && local.syncVersion > seq
}

async function applyProject(db: Db, row: ProjectRowPayload, seq: number): Promise<boolean> {
  const [local] = await db.select().from(projects).where(eq(projects.id, row.id))
  if (local && keepsLocal(local, row, seq)) return false
  const values = { ...row, syncVersion: seq }
  await db.insert(projects).values(values).onConflictDoUpdate({ target: projects.id, set: values })
  return true
}

async function applySection(db: Db, row: SectionRowPayload, seq: number): Promise<boolean> {
  const [local] = await db.select().from(sections).where(eq(sections.id, row.id))
  if (local && keepsLocal(local, row, seq)) return false
  const values = { ...row, syncVersion: seq }
  await db.insert(sections).values(values).onConflictDoUpdate({ target: sections.id, set: values })
  return true
}

function withConsistentTimeZone(row: TaskRowPayload): TaskRowPayload {
  return row.dueTime === null ? { ...row, dueTimeZone: null } : row
}

async function applyTask(db: Db, row: TaskRowPayload, seq: number): Promise<boolean> {
  const [local] = await db.select().from(tasks).where(eq(tasks.id, row.id))
  if (local && keepsLocal(local, row, seq)) return false
  const values = { ...withConsistentTimeZone(row), syncVersion: seq }
  await db.insert(tasks).values(values).onConflictDoUpdate({ target: tasks.id, set: values })
  return true
}

async function applyFavoritePlace(db: Db, row: FavoritePlaceRowPayload, seq: number): Promise<boolean> {
  const [local] = await db.select().from(favoritePlaces).where(eq(favoritePlaces.id, row.id))
  if (local && keepsLocal(local, row, seq)) return false
  const values = { ...row, syncVersion: seq }
  await db.insert(favoritePlaces).values(values).onConflictDoUpdate({ target: favoritePlaces.id, set: values })
  return true
}

function observeUpdates({ projects, sections, tasks, favoritePlaces }: SyncPayload): void {
  for (const row of [...projects, ...sections, ...tasks, ...favoritePlaces]) observeUpdate(row.updatedAt)
}

export async function applyPayload(db: Db, payload: SyncPayload, seq: number): Promise<number> {
  observeUpdates(payload)
  let applied = 0
  for (const row of payload.projects) if (await applyProject(db, row, seq)) applied += 1
  for (const row of payload.sections) if (await applySection(db, row, seq)) applied += 1
  for (const row of payload.tasks) if (await applyTask(db, row, seq)) applied += 1
  for (const row of payload.favoritePlaces) if (await applyFavoritePlace(db, row, seq)) applied += 1
  return applied
}

export async function stampAcceptedRow(db: Db, entry: SyncTableEntry, row: StampedRow, seq: number): Promise<void> {
  await db.run(
    sql`update ${entry.table} set sync_version = ${seq}
        where id = ${row.id} and updated_at = ${row.updatedAt} and sync_version is null`,
  )
}
