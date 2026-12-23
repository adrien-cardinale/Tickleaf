import type { ImportSource } from "@tickleaf/core"
import { type Db, projects, tasks } from "@tickleaf/db"
import { and, isNotNull, isNull, max } from "@tickleaf/db/orm"
import type { GraphList } from "./graph-types"
import { isDefaultList } from "./read-account"
import { sourceKey } from "./source-ids"

export type RowRef = {
  id: string
  title: string
  parentId: string | null
  spaceId: string | null
  deletedAt: string | null
  source: ImportSource
}

/** What earlier imports left in the database, by Graph identifier. */
export type ImportIndex = {
  lists: Map<string, RowRef>
  tasks: Map<string, RowRef>
  /** Tasks of a shared list known under the identifier of another member, which stays. */
  foreign: Set<string>
  /** Every imported step, deleted ones included, as given by stepKey. */
  steps: Set<string>
  nextProjectPosition: number
  /** Position of the last living task of each list, the inbox under null. */
  lastTaskPositions: Map<string | null, number>
}

/** Sharing a list leaves a deleted copy of each row behind: the living one wins, then the last one that lived. */
function isBetter(candidate: RowRef, current: RowRef | undefined): boolean {
  if (!current || current.deletedAt === null) return !current || (candidate.deletedAt === null && isPersonal(candidate))
  return candidate.deletedAt === null || candidate.deletedAt > current.deletedAt
}

function isPersonal({ spaceId }: RowRef): boolean {
  return spaceId === null
}

export function stepKey(taskKey: string, stepGraphId: string): string {
  return `${taskKey} ${stepGraphId}`
}

function indexBySource(refs: readonly RowRef[]): Map<string, RowRef> {
  const index = new Map<string, RowRef>()
  for (const ref of refs) if (isBetter(ref, index.get(ref.source.id))) index.set(ref.source.id, ref)
  return index
}

type LoadedRow = Omit<RowRef, "source"> & { source: ImportSource | null }

function fromMicrosoft(rows: readonly LoadedRow[]): RowRef[] {
  return rows.flatMap(({ source, ...row }) => (source?.provider === "microsoft-todo" ? { ...row, source } : []))
}

export async function loadImportIndex(db: Db): Promise<ImportIndex> {
  const projectRows = await db
    .select({
      id: projects.id,
      title: projects.name,
      parentId: projects.parentId,
      spaceId: projects.spaceId,
      deletedAt: projects.deletedAt,
      source: projects.source,
    })
    .from(projects)
    .where(isNotNull(projects.source))
  const taskRows = await db
    .select({
      id: tasks.id,
      title: tasks.title,
      parentId: tasks.parentId,
      spaceId: tasks.spaceId,
      deletedAt: tasks.deletedAt,
      source: tasks.source,
    })
    .from(tasks)
    .where(isNotNull(tasks.source))
  const [lastProject] = await db.select({ value: max(projects.position) }).from(projects)
  const lastTasks = await db
    .select({ projectId: tasks.projectId, value: max(tasks.position) })
    .from(tasks)
    .where(and(isNull(tasks.deletedAt), isNull(tasks.parentId)))
    .groupBy(tasks.projectId)
  const sourcedTasks = fromMicrosoft(taskRows)
  return {
    lists: indexBySource(fromMicrosoft(projectRows)),
    // Steps have the key of their task instead.
    tasks: indexBySource(sourcedTasks.filter((ref) => ref.source.extra?.list !== undefined)),
    foreign: new Set(),
    steps: new Set(
      sourcedTasks.flatMap(({ source }) => (source.extra?.task ? [stepKey(source.extra.task, source.id)] : [])),
    ),
    nextProjectPosition: (lastProject?.value ?? -1) + 1,
    lastTaskPositions: new Map(lastTasks.map(({ projectId, value }) => [projectId, value ?? -1])),
  }
}

/** An account is known by its default list: the permission asked for does not give the name of its owner. */
export function accountKeyOf(lists: readonly GraphList[]): string | null {
  const list = lists.find(isDefaultList)
  return list ? sourceKey(list.id) : null
}

export type UnseenTask = { graphId: string; ref: RowRef; listKey: string }

/** Living imported tasks that the lists of this reading no longer have. */
export function unseenTasks(index: ImportIndex, seen: ReadonlySet<string>): UnseenTask[] {
  const unseen: UnseenTask[] = []
  for (const [graphId, ref] of index.tasks) {
    const listKey = ref.source.extra?.list
    if (listKey !== undefined && ref.deletedAt === null && !seen.has(graphId)) unseen.push({ graphId, ref, listKey })
  }
  return unseen
}
