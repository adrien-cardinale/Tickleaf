import type { ImportSource } from "@tickleaf/core"
import { type Db, projects, tasks } from "@tickleaf/db"
import { isNotNull, max } from "@tickleaf/db/orm"
import type { GraphList } from "./graph-types"
import { isDefaultList } from "./read-account"
import { sourceKey } from "./source-ids"

export type RowRef = {
  id: string
  parentId: string | null
  spaceId: string | null
  deletedAt: string | null
  source: ImportSource
}

/** What earlier imports left in the database, by Graph identifier. */
export type ImportIndex = {
  lists: Map<string, RowRef>
  tasks: Map<string, RowRef>
  /** Every imported row, steps and deleted ones included. */
  rowIds: Set<string>
  nextProjectPosition: number
  nextTaskPosition: number
}

/** A list copied into a shared space leaves a deleted row behind: the living one wins, then the personal one. */
function isBetter(candidate: RowRef, current: RowRef | undefined): boolean {
  if (!current) return true
  if ((candidate.deletedAt === null) !== (current.deletedAt === null)) return candidate.deletedAt === null
  return candidate.spaceId === null && current.spaceId !== null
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
      parentId: tasks.parentId,
      spaceId: tasks.spaceId,
      deletedAt: tasks.deletedAt,
      source: tasks.source,
    })
    .from(tasks)
    .where(isNotNull(tasks.source))
  const [lastProject] = await db.select({ value: max(projects.position) }).from(projects)
  const [lastTask] = await db.select({ value: max(tasks.position) }).from(tasks)
  const sourcedTasks = fromMicrosoft(taskRows)
  return {
    lists: indexBySource(fromMicrosoft(projectRows)),
    // Steps are found from their task. A task nested under another one in Tickleaf still has the key of its list.
    tasks: indexBySource(sourcedTasks.filter((ref) => ref.parentId === null || ref.source.extra?.list !== undefined)),
    rowIds: new Set(taskRows.map((row) => row.id)),
    nextProjectPosition: (lastProject?.value ?? -1) + 1,
    nextTaskPosition: (lastTask?.value ?? -1) + 1,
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
