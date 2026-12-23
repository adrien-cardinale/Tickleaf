import { doubtfulLists, type ListCopy, matchLists } from "@tickleaf/core"
import { type Db, type ProjectRow, projects, sections, type TaskRow, tasks } from "@tickleaf/db"
import { and, eq, inArray, isNotNull, isNull } from "@tickleaf/db/orm"

/** One of my lists that a list shared with me already holds, or may hold when `certain` is false. */
export type OwnCopy = {
  mineId: string
  sharedId: string
  mineName: string
  sharedName: string
  spaceId: string
  certain: boolean
}

const IDS_PER_QUERY = 500

async function subtasksOfAll(db: Db, parents: readonly TaskRow[]): Promise<TaskRow[]> {
  const known = new Set(parents.map(({ id }) => id))
  const found: TaskRow[] = []
  for (let start = 0; start < parents.length; start += IDS_PER_QUERY) {
    const ids = parents.slice(start, start + IDS_PER_QUERY).map(({ id }) => id)
    found.push(...(await db.select().from(tasks).where(inArray(tasks.parentId, ids))))
  }
  return found.filter(({ id }) => !known.has(id))
}

async function tasksIn(db: Db, project: ProjectRow): Promise<TaskRow[]> {
  const rows = (await db.select().from(tasks).where(eq(tasks.projectId, project.id))).filter(
    ({ spaceId }) => spaceId === project.spaceId,
  )
  return [...rows, ...(await subtasksOfAll(db, rows))]
}

/** A list with everything it holds, deleted rows included: a deletion must win over an older copy. */
export async function readListCopy(db: Db, project: ProjectRow): Promise<ListCopy> {
  const sectionRows = await db.select().from(sections).where(eq(sections.projectId, project.id))
  return {
    project,
    tasks: await tasksIn(db, project),
    sections: sectionRows.filter(({ spaceId }) => spaceId === project.spaceId),
  }
}

/**
 * The tasks that I moved out of the list in Tickleaf. Without them they would pass for tasks deleted at Microsoft,
 * and would disappear for everyone.
 */
export async function readMovedTasks(db: Db, mine: ListCopy): Promise<TaskRow[]> {
  const listKeys = new Set(mine.tasks.flatMap(({ source }) => source?.extra?.list ?? []))
  if (listKeys.size === 0) return []
  const known = new Set(mine.tasks.map(({ id }) => id))
  const sourced = await db
    .select()
    .from(tasks)
    .where(and(isNull(tasks.spaceId), isNull(tasks.deletedAt), isNotNull(tasks.source)))
  const moved = sourced.filter(({ id, source }) => !known.has(id) && listKeys.has(source?.extra?.list ?? ""))
  return [...moved, ...(await subtasksOfAll(db, moved))]
}

async function holdsImportedTask(db: Db, { id }: ProjectRow): Promise<boolean> {
  const [task] = await db
    .select({ id: tasks.id })
    .from(tasks)
    .where(and(eq(tasks.projectId, id), isNotNull(tasks.source)))
    .limit(1)
  return task !== undefined
}

async function importedLists(db: Db): Promise<ProjectRow[]> {
  const active = await db
    .select()
    .from(projects)
    .where(and(isNull(projects.deletedAt), isNull(projects.archivedAt)))
  const imported: ProjectRow[] = []
  for (const project of active) {
    if (project.source !== null || (await holdsImportedTask(db, project))) imported.push(project)
  }
  return imported
}

/** My private lists that are copies of lists shared with me: both came from the same list at Microsoft. */
export async function findOwnCopies(db: Db): Promise<OwnCopy[]> {
  const lists = await importedLists(db)
  const mine = lists.filter(({ spaceId }) => spaceId === null)
  const shared = lists.filter(({ spaceId }) => spaceId !== null)
  if (mine.length === 0 || shared.length === 0) return []
  const myCopies = await Promise.all(mine.map((project) => readListCopy(db, project)))
  const sharedCopies = await Promise.all(shared.map((project) => readListCopy(db, project)))
  const byId = new Map(lists.map((project) => [project.id, project]))
  const described = (certain: boolean) => (pair: { mineId: string; sharedId: string }) => {
    const [my, other] = [byId.get(pair.mineId), byId.get(pair.sharedId)]
    if (!my || !other?.spaceId) return []
    return [{ ...pair, mineName: my.name, sharedName: other.name, spaceId: other.spaceId, certain }]
  }
  return [
    ...matchLists(myCopies, sharedCopies).flatMap(described(true)),
    ...doubtfulLists(myCopies, sharedCopies).flatMap(described(false)),
  ]
}
