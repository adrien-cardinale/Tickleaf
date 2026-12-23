import { type ListCopy, type MergePlan, type RowPatch, repairMergedList } from "@tickleaf/core"
import { type Db, projects, tasks } from "@tickleaf/db"
import { and, eq, inArray, isNotNull, isNull, or, type SQL, sql } from "@tickleaf/db/orm"
import { observeUpdate } from "@/lib/services/clock"
import { readListCopy } from "@/lib/sharing/list-copies"
import type { SyncPayload } from "./sync-schemas"
import { clearSyncSetting, readSyncSettings, writeSyncSetting } from "./sync-settings"

// Relatives can merge their copies of a list at the same moment without seeing each other. Whoever receives both puts
// the list in order. Everyone finds the same result and gives it the same dates, so that nobody answers anybody.

const IDS_PER_QUERY = 1000

function chunksOf(ids: readonly string[]): string[][] {
  const chunks: string[][] = []
  for (let start = 0; start < ids.length; start += IDS_PER_QUERY) chunks.push(ids.slice(start, start + IDS_PER_QUERY))
  return chunks
}

function tasksOf(db: Db, projectId: string): SQL | undefined {
  const own = db.select({ id: tasks.id }).from(tasks).where(eq(tasks.projectId, projectId))
  return or(eq(tasks.projectId, projectId), inArray(tasks.parentId, own))
}

/** The lists that hold these tasks, directly or through the parent of a subtask. */
async function listsHolding(db: Db, taskIds: readonly string[]): Promise<Set<string>> {
  const lists = new Set<string>()
  const parentIds = new Set<string>()
  for (const chunk of chunksOf(taskIds)) {
    const rows = await db.select().from(tasks).where(inArray(tasks.id, chunk))
    for (const { projectId, parentId } of rows) {
      if (projectId !== null) lists.add(projectId)
      else if (parentId !== null) parentIds.add(parentId)
    }
  }
  for (const chunk of chunksOf([...parentIds])) {
    const parents = await db.selectDistinct({ id: tasks.projectId }).from(tasks).where(inArray(tasks.id, chunk))
    for (const { id } of parents) if (id !== null) lists.add(id)
  }
  return lists
}

async function wasMerged(db: Db, spaceId: string, projectId: string): Promise<boolean> {
  const isMergedRow = and(
    isNotNull(tasks.source),
    isNotNull(sql`json_extract(${tasks.source}, '$.mergedSince')`),
    eq(tasks.spaceId, spaceId),
  )
  const [row] = await db
    .select({ id: tasks.id })
    .from(tasks)
    .where(and(tasksOf(db, projectId), isMergedRow))
    .limit(1)
  return row !== undefined
}

/** Remembers the merged lists that received changes, in the transaction that writes them: closing the app loses none. */
export async function noteMergedLists(db: Db, spaceId: string, payloads: readonly SyncPayload[]): Promise<void> {
  const taskIds = [...new Set(payloads.flatMap((payload) => payload.tasks.map(({ id }) => id)))]
  const received = await listsHolding(db, taskIds)
  for (const { id } of payloads.flatMap((payload) => payload.projects)) received.add(id)
  const { repairs } = await readSyncSettings(db, spaceId)
  const noted = new Set(repairs)
  for (const id of received) if (!noted.has(id) && (await wasMerged(db, spaceId, id))) noted.add(id)
  if (noted.size > repairs.length) await writeSyncSetting(db, "repairs", JSON.stringify([...noted]), spaceId)
}

async function readSharedList(db: Db, spaceId: string, projectId: string): Promise<ListCopy | null> {
  const [project] = await db
    .select()
    .from(projects)
    .where(and(eq(projects.id, projectId), eq(projects.spaceId, spaceId), isNull(projects.deletedAt)))
  return project ? readListCopy(db, project) : null
}

type Repaired = { id: string; updatedAt: string; clocks: Record<string, string> }

/** The date comes from the clocks alone, never from this device. */
function writtenBy({ values, clocks }: RowPatch<object>, row: Repaired) {
  const updatedAt = Object.values(clocks).reduce((last, clock) => (clock > last ? clock : last), row.updatedAt)
  return { ...values, clocks: { ...row.clocks, ...clocks }, updatedAt, syncVersion: null }
}

async function carryOut(db: Db, list: ListCopy, plan: MergePlan): Promise<number> {
  const rows = new Map(list.tasks.map((task) => [task.id, task]))
  let written = 0
  for (const patch of [...plan.patch, ...plan.delete]) {
    const row = rows.get(patch.id)
    if (!row) continue
    const changes = writtenBy(patch, row)
    observeUpdate(changes.updatedAt)
    await db.update(tasks).set(changes).where(eq(tasks.id, patch.id))
    written += 1
  }
  return written
}

/** Puts the noted lists of a space in order. Gives the number of rows written, which remain to be sent. */
export async function repairNotedLists(db: Db, spaceId: string): Promise<number> {
  const { repairs } = await readSyncSettings(db, spaceId)
  if (repairs.length === 0) return 0
  let written = 0
  for (const projectId of repairs) {
    const list = await readSharedList(db, spaceId, projectId)
    if (list) written += await carryOut(db, list, repairMergedList(list))
  }
  await clearSyncSetting(db, "repairs", spaceId)
  return written
}
