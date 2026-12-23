import {
  attachments,
  type Db,
  fileGrants,
  fileOrigins,
  members,
  projects,
  type SpaceRow,
  sections,
  spaces,
  syncState,
  taskOverlays,
  tasks,
} from "@tickleaf/db"
import { and, desc, eq, inArray, isNull, like, ne, sql } from "@tickleaf/db/orm"
import { nowIso, touched } from "@/lib/services/clock"

const SPACE_TABLES = [projects, sections, tasks, attachments, members] as const

/** What the sync remembers about the log of a space: without it, the log is read again from the start. */
export async function forgetLog(db: Db, spaceId: string): Promise<void> {
  await db.delete(syncState).where(like(syncState.key, `%:${spaceId}`))
}

export async function hasRows(db: Db, spaceId: string): Promise<boolean> {
  for (const table of SPACE_TABLES) {
    const [row] = await db.select({ id: table.id }).from(table).where(eq(table.spaceId, spaceId)).limit(1)
    if (row) return true
  }
  return false
}

export async function retireSpace(db: Db, spaceId: string): Promise<void> {
  await db
    .update(spaces)
    .set({ deletedAt: nowIso(), ...touched() })
    .where(and(eq(spaces.id, spaceId), isNull(spaces.deletedAt)))
}

/**
 * Moves every row to the log that replaces the one of the space. Ids stay, so nothing is duplicated. All the rows
 * become pending, so an edit made offline, or sent to the old log too late for the others to read it, is sent again.
 */
export async function relabelSpace(db: Db, from: string, to: string): Promise<void> {
  for (const table of SPACE_TABLES) {
    await db.update(table).set({ spaceId: to, syncVersion: null }).where(eq(table.spaceId, from))
  }
  await db.run(sql`update or ignore ${fileGrants} set space_id = ${to} where space_id = ${from}`)
  await db.update(fileOrigins).set({ fromSpaceId: to }).where(eq(fileOrigins.fromSpaceId, from))
  await forgetLog(db, from)
  await forgetLog(db, to)
  await retireSpace(db, from)
}

/** Rows are dropped, not tombstoned, so the other members lose nothing. */
export async function dropRows(db: Db, spaceId: string): Promise<void> {
  for (const table of SPACE_TABLES) await db.delete(table).where(eq(table.spaceId, spaceId))
  await forgetLog(db, spaceId)
}

/** Erases a space from this device only. */
export async function purgeSpace(db: Db, spaceId: string): Promise<void> {
  const spaceTasks = db.select({ id: tasks.id }).from(tasks).where(eq(tasks.spaceId, spaceId))
  await db
    .update(taskOverlays)
    .set({ deletedAt: nowIso(), ...touched() })
    .where(and(inArray(taskOverlays.id, spaceTasks), isNull(taskOverlays.deletedAt)))
  await dropRows(db, spaceId)
  await db.delete(fileGrants).where(eq(fileGrants.spaceId, spaceId))
  await retireSpace(db, spaceId)
}

/** The active space that took over from an older one. My member id stays the same from one key to the next. */
export async function successorOf(db: Db, space: Pick<SpaceRow, "id" | "memberId">): Promise<SpaceRow | null> {
  const [successor] = await db
    .select()
    .from(spaces)
    .where(and(eq(spaces.memberId, space.memberId), ne(spaces.id, space.id), isNull(spaces.deletedAt)))
    .orderBy(desc(spaces.createdAt))
    .limit(1)
  return successor ?? null
}
