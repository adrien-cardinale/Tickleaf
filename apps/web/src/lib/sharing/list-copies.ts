import { type CopiedTask, doubtfulLists, type ListCopy, matchLists } from "@tickleaf/core"
import { type Db, type ProjectRow, projects, sections, type TaskRow, tasks } from "@tickleaf/db"
import { and, eq, inArray, isNotNull, isNull } from "@tickleaf/db/orm"
import { sourceKey } from "../import/source-ids"
import { commonRows, listKeyOf, sourceForSpace } from "../import/source-origin"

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

/** With the key by which its tasks name it: the engine tells by it which ones were moved into the list. */
function withListKey<Row extends Pick<ProjectRow, "source">>(project: Row): Row {
  const { source } = project
  const list = listKeyOf(project)
  return source && list ? { ...project, source: { ...source, extra: { ...source.extra, list } } } : project
}

/** A list with everything it holds, deleted rows included: a deletion must win over an older copy. */
export async function readListCopy(db: Db, project: ProjectRow): Promise<ListCopy> {
  const sectionRows = await db.select().from(sections).where(eq(sections.projectId, project.id))
  return {
    project: withListKey(project),
    tasks: await tasksIn(db, project),
    sections: sectionRows.filter(({ spaceId }) => spaceId === project.spaceId),
  }
}

/** Imported rows out of my copy. A copy of the list that was shared or merged leaves deleted rows, which tell nothing. */
async function importedRowsElsewhere(db: Db, mine: ListCopy, listKey: string): Promise<TaskRow[]> {
  const removed = await db.select().from(projects).where(isNotNull(projects.deletedAt))
  const formerCopies = new Set<string | null>(
    removed.filter((project) => listKeyOf(project) === listKey).map(({ id }) => id),
  )
  const known = new Set(mine.tasks.map(({ id }) => id))
  const rows = await db.select().from(tasks).where(isNotNull(tasks.source))
  const tellsSomething = ({ deletedAt, projectId, parentId }: TaskRow) =>
    deletedAt === null || (parentId === null && !formerCopies.has(projectId))
  return rows.filter((row) => !known.has(row.id) && tellsSomething(row))
}

/** Moving a task to a shared list leaves a deleted row here, whose copy was read at the same moment. */
function becameThat(gone: CopiedTask, row: TaskRow, target: ProjectRow): boolean {
  const isStepOfCopy = row.source?.extra?.task !== undefined && row.parentId !== null
  if (gone.source?.id !== row.source?.id || isStepOfCopy) return false
  return row.spaceId !== target.spaceId || gone.source?.importedAt === row.source?.importedAt
}

// What was done to it elsewhere, deletion and steps included, says nothing about the task of the others.
function asWitness(row: TaskRow, projectId: string): CopiedTask {
  const { deletedAt: _, projectId: __, parentId: ___, ...clocks } = row.clocks
  return readInPart({ ...row, projectId, parentId: null, deletedAt: null, clocks })
}

function readInPart(task: CopiedTask): CopiedTask {
  return task.source ? { ...task, source: { ...task.source, fullReadAt: null } } : task
}

const NO_SOURCE = Symbol("born here")

function sourceKeyOf({ source }: CopiedTask): string | symbol {
  return source ? sourceKey(source.id) : NO_SOURCE
}

export type CopyToMerge = {
  copy: ListCopy
  /** Tasks of the copy that I moved elsewhere: see MergeChoices. */
  movedOut: ReadonlySet<string>
}

/**
 * My list as it has to be compared with the shared one: with the tasks that I moved out of it, which would otherwise
 * pass for deleted at Microsoft and disappear for everyone.
 */
export async function readCopyToMerge(db: Db, mine: ListCopy, target: ProjectRow): Promise<CopyToMerge> {
  const listKey = listKeyOf(mine.project)
  if (listKey === null) {
    const all = mine.tasks.map((task) => ({ ...task, source: sourceForSpace(task.source, false) }))
    return { copy: { ...mine, tasks: all }, movedOut: new Set() }
  }
  const elsewhere = await importedRowsElsewhere(db, mine, listKey)
  const inSpaces = elsewhere.filter(({ spaceId, deletedAt }) => spaceId !== null && deletedAt === null)
  const relocations = new Map(
    mine.tasks.flatMap((gone) => {
      const row = gone.deletedAt === null ? undefined : inSpaces.find((other) => becameThat(gone, other, target))
      return row ? [[gone.id, row] as const] : []
    }),
  )
  const kept = mine.tasks.filter(({ id, parentId }) => !relocations.has(id) && !relocations.has(parentId ?? ""))
  const inPrivate = elsewhere.filter(({ spaceId }) => spaceId === null)
  const left = [...inPrivate, ...relocations.values()]

  const keptSources = new Set(kept.map(({ source }) => source?.id))
  // In another space, a task no longer names its list.
  const relocated = mine.tasks.flatMap((gone) => {
    const row = relocations.get(gone.id)
    return row && gone.source?.extra?.list === listKey ? [row] : []
  })
  const fromHere = [...inPrivate.filter(({ source }) => source?.extra?.list === listKey), ...relocated]
  const tasksOut = fromHere.filter(({ source }) => !keptSources.has(source?.id))
  const bySource = new Map(tasksOut.map((row) => [row.source?.id, asWitness(row, mine.project.id)]))
  // A step moved out of a task that is still here: what its task lacks is no longer proof of anything.
  const withoutAll = new Set<string | symbol | undefined>(left.map(({ source }) => source?.extra?.task))
  const tasksHere = kept.map((task) => (withoutAll.has(sourceKeyOf(task)) ? readInPart(task) : task))
  const witnesses = [...bySource.values()]
  const compared = [...tasksHere, ...witnesses]
  const common = commonRows(mine.project, compared)
  const all = compared.map((task) => ({ ...task, source: sourceForSpace(task.source, common.has(task)) }))
  const project = { ...mine.project, source: sourceForSpace(mine.project.source, mine.project.source?.shared === true) }
  return { copy: { ...mine, project, tasks: all }, movedOut: new Set(witnesses.map(({ id }) => id)) }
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
