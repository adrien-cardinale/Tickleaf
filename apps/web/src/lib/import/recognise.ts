import {
  type CopiedTask,
  DEFAULT_PRIORITY,
  normalizedText,
  OTHER_LIST,
  pairTasks,
  type TaskNode,
  taskTree,
  timeOf,
} from "@tickleaf/core"
import { type Db, projects, type TaskRow } from "@tickleaf/db"
import { and, eq, isNull } from "@tickleaf/db/orm"
import { readListCopy } from "@/lib/sharing/list-copies"
import type { IncomingTask } from "./apply-tasks"
import type { TodoTask } from "./graph-types"
import type { ImportIndex, RowRef } from "./import-index"
import { type MappedStep, type MappedTask, type MappingContext, mapStep, mapTask } from "./map-task"
import { listKeyOf } from "./source-origin"

/*
 * The members of a shared list each see their own identifiers at Microsoft. A task or a step that came in through the
 * copy of somebody else is recognised here as it would be in a merge, instead of being added a second time.
 */

const NO_CHOICE: ReadonlyMap<string, string> = new Map()

function asRead(id: string, position: number, values: MappedTask | MappedStep, parentId: string | null): CopiedTask {
  return {
    id,
    description: "",
    due: null,
    dueTime: null,
    dueTimeZone: null,
    recurrence: null,
    priority: DEFAULT_PRIORITY,
    labels: [],
    links: [],
    ...values,
    reminderAt: null,
    focusDate: null,
    place: null,
    projectId: null,
    sectionId: null,
    assigneeId: null,
    spaceId: null,
    parentId,
    position,
    updatedAt: values.createdAt,
    deletedAt: null,
    clocks: {},
  }
}

function stepNodes(task: TodoTask, mapping: MappingContext): TaskNode[] {
  return (task.checklistItems ?? []).map((item, position) => {
    const { values } = mapStep(item, task, mapping)
    return { task: asRead(item.id, position, values, task.id), children: [] }
  })
}

/** Row of each thing read, by its Graph identifier. */
function pairsOf(rows: readonly TaskNode[], read: readonly TaskNode[], listReadAt: number, importedAt: string) {
  const reads = { shared: listReadAt, mine: timeOf(importedAt) }
  const { pairs } = pairTasks(rows, read, reads, ({ id }) => id, NO_CHOICE)
  return new Map(pairs.flatMap(({ shared, mine }) => (shared && mine ? [[mine.task.id, shared.task] as const] : [])))
}

/** Rows of steps, by the identifier that this account gives them. */
export function recogniseSteps(
  task: TodoTask,
  row: TaskRow,
  children: readonly TaskRow[],
  mapping: MappingContext,
): Map<string, string> {
  if (row.spaceId === null || children.length === 0) return new Map()
  const items = new Set(task.checklistItems?.map(({ id }) => id))
  const known = new Set(children.map(({ source }) => source?.id))
  const read = stepNodes(task, mapping).filter((node) => !known.has(node.task.id))
  const unclaimed = children.filter(({ source }) => source !== null && !items.has(source.id))
  if (read.length === 0 || unclaimed.length === 0) return new Map()
  const nodes = unclaimed.map((child) => ({ task: child, children: [] }))
  const pairs = pairsOf(nodes, read, timeOf(row.source?.importedAt), mapping.importedAt)
  return new Map([...pairs].map(([graphId, step]) => [graphId, step.id]))
}

async function recogniseInList(
  db: Db,
  projectId: string,
  incoming: readonly IncomingTask[],
  { index, mapping, seen }: { index: ImportIndex; mapping: MappingContext; seen: ReadonlySet<string> },
): Promise<string[]> {
  const unknown = incoming.filter(({ task }) => !index.tasks.has(task.id))
  if (unknown.length === 0) return []
  const [project] = await db
    .select()
    .from(projects)
    .where(and(eq(projects.id, projectId), isNull(projects.deletedAt)))
  if (!project) return []
  const { tasks } = await readListCopy(db, project)
  const nodes = taskTree(tasks).filter(({ task }) => task.source !== null && !seen.has(task.source.id))
  const read = unknown.map(({ task, listId, rank }) => ({
    task: asRead(task.id, rank, mapTask(task, listId, mapping).values, null),
    children: stepNodes(task, mapping),
  }))
  const titles = new Map(unknown.map(({ task }) => [task.id, task.title ?? ""]))
  const home = listKeyOf(project)
  const recognised: string[] = []
  for (const [graphId, { id, title, parentId, spaceId, deletedAt, source }] of pairsOf(
    nodes,
    read,
    timeOf(project.source?.importedAt),
    mapping.importedAt,
  )) {
    // Read by a member of this list, who may well be me: another title is then another task, added as this one left.
    const isOfList = source?.extra?.list === home
    if (source === null || (isOfList && normalizedText(title) !== normalizedText(titles.get(graphId) ?? ""))) continue
    const ref: RowRef = { id, title, parentId, spaceId, deletedAt, source }
    index.tasks.set(graphId, ref)
    // The row takes the identifier of whoever keeps the list up to date, unless this one already has one of the list:
    // two members would otherwise give it theirs in turn.
    if (isOfList || source.extra?.list === OTHER_LIST) index.foreign.add(graphId)
    recognised.push(id)
  }
  return recognised
}

/** Finds the unknown tasks of the lists that are shared in Tickleaf among those they hold. Gives the rows found. */
export async function recogniseSharedTasks(
  db: Db,
  incoming: readonly IncomingTask[],
  { index, mapping }: { index: ImportIndex; mapping: MappingContext },
): Promise<ReadonlySet<string>> {
  const byList = new Map<string, IncomingTask[]>()
  for (const one of incoming) {
    const { projectId, spaceId, removed } = one.placement
    if (projectId === null || spaceId === null || removed) continue
    const list = byList.get(projectId)
    if (list) list.push(one)
    else byList.set(projectId, [one])
  }
  const seen = new Set(incoming.map(({ task }) => task.id))
  const found = new Set<string>()
  for (const [projectId, list] of byList) {
    for (const id of await recogniseInList(db, projectId, list, { index, mapping, seen })) found.add(id)
  }
  return found
}
