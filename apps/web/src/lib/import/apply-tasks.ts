import { type ImportSource, OTHER_LIST } from "@tickleaf/core"
import { attachments, type Db, type NewTaskRow, projects, type TaskRow, taskOverlays, tasks } from "@tickleaf/db"
import { and, eq, inArray, isNull } from "@tickleaf/db/orm"
import { newIdLike } from "@/lib/services/clock"
import type { Placement } from "./apply-lists"
import type { GraphChecklistItem, TodoTask } from "./graph-types"
import { type ImportIndex, type RowRef, stepKey } from "./import-index"
import { type MappedStep, type MappedTask, type MappingContext, mapLink, mapStep, mapTask } from "./map-task"
import { recogniseSteps } from "./recognise"
import {
  changedAfterDeletion,
  type ImportStamps,
  type RowUpdate,
  reviveRow,
  updateRow,
  wasTouchedInTickleaf,
} from "./reconcile"
import type { KeptChange, MappedField, ReportBuilder } from "./report"
import { isImportedId, rowIdFor, sourceKey } from "./source-ids"
import { sourceForSpace } from "./source-origin"

/** 27 columns a row: SQLite takes 32,766 values in one statement. */
const INSERT_SIZE = 400
const LOOKUP_SIZE = 1000

export type IncomingTask = {
  task: TodoTask
  listId: string
  listName: string
  /** Shared at Microsoft: other people have its tasks there. */
  isShared: boolean
  /** Rank in its list at Microsoft. */
  rank: number
  placement: Placement
}

export type TaskContext = {
  index: ImportIndex
  stamps: ImportStamps
  mapping: MappingContext
  restoreDeleted: boolean
  report: ReportBuilder
}

/** A task that is now in Tickleaf, for its files. */
export type AppliedTask = {
  rowId: string
  spaceId: string | null
  /** It was deleted in Tickleaf and comes back: its files may have been erased since. */
  revived: boolean
  incoming: IncomingTask
}

type TaskPlace = Pick<TaskRow, "projectId" | "spaceId">

export function chunksOf<Item>(items: readonly Item[], size: number): Item[][] {
  const chunks: Item[][] = []
  for (let start = 0; start < items.length; start += size) chunks.push(items.slice(start, start + size))
  return chunks
}

async function rowsWhereIn(db: Db, column: "id" | "parentId", ids: readonly string[]): Promise<TaskRow[]> {
  const rows: TaskRow[] = []
  for (const chunk of chunksOf(ids, LOOKUP_SIZE)) {
    rows.push(...(await db.select().from(tasks).where(inArray(tasks[column], chunk))))
  }
  return rows
}

function byParent(rows: readonly TaskRow[]): Map<string, TaskRow[]> {
  const groups = new Map<string, TaskRow[]>()
  for (const row of rows) {
    const group = groups.get(row.parentId ?? "")
    if (group) group.push(row)
    else groups.set(row.parentId ?? "", [row])
  }
  return groups
}

/** The reminder of a shared task is saved apart, and changing it leaves no trace on the row of the task. */
async function tasksWithOwnReminder(db: Db, rows: readonly TaskRow[]): Promise<Set<string>> {
  const importedAt = new Map(
    rows.flatMap(({ id, spaceId, source }) => (spaceId && source ? [[id, source.importedAt]] : [])),
  )
  const changed = new Set<string>()
  for (const chunk of chunksOf([...importedAt.keys()], LOOKUP_SIZE)) {
    const overlays = await db.select().from(taskOverlays).where(inArray(taskOverlays.id, chunk))
    for (const { id, clocks, updatedAt } of overlays) {
      if ((clocks.reminderAt ?? updatedAt) > (importedAt.get(id) ?? "")) changed.add(id)
    }
  }
  return changed
}

type Writes = { inserts: NewTaskRow[]; updates: { id: string; changes: Partial<NewTaskRow> }[] }

/** The reminder of a shared task is personal: it travels apart from the task. */
async function writeOverlay(db: Db, id: string, reminderAt: string | null, { imported }: ImportStamps): Promise<void> {
  const [row] = await db.select().from(taskOverlays).where(eq(taskOverlays.id, id))
  const changes = {
    reminderAt,
    updatedAt: row && row.updatedAt > imported ? row.updatedAt : imported,
    deletedAt: null,
    syncVersion: null,
    clocks: { ...row?.clocks, reminderAt: imported },
  }
  if (row) await db.update(taskOverlays).set(changes).where(eq(taskOverlays.id, id))
  else if (reminderAt !== null) await db.insert(taskOverlays).values({ id, createdAt: imported, ...changes })
}

async function write(db: Db, { inserts, updates }: Writes, stamps: ImportStamps, spaces: Map<string, string | null>) {
  for (const chunk of chunksOf(inserts, INSERT_SIZE)) await db.insert(tasks).values(chunk)
  for (const { id, changes } of updates) await db.update(tasks).set(changes).where(eq(tasks.id, id))
  const reminders = [...inserts.map((row) => ({ id: row.id, changes: row })), ...updates]
  for (const { id, changes } of reminders) {
    const isShared = (spaces.get(id) ?? null) !== null
    if (isShared && changes.reminderAt !== undefined) await writeOverlay(db, id, changes.reminderAt, stamps)
  }
}

function newRow(
  values: MappedTask | MappedStep,
  row: Omit<NewTaskRow, "title" | "updatedAt" | "createdAt">,
  at: string,
) {
  return { ...row, ...values, updatedAt: at } satisfies NewTaskRow
}

type RowForTask = { incoming: IncomingTask; rowId: string | null }

function recordTask({ incoming, rowId }: RowForTask, fields: readonly MappedField[], report: ReportBuilder) {
  const { task, listName } = incoming
  const item = { list: listName, title: task.title ?? "", taskId: rowId }
  report.record("task", fields, item)
  for (const resource of task.linkedResources ?? []) report.record("link", mapLink(resource).fields, item)
  for (const field of ["checklistItems", "linkedResources"] as const) {
    if (task[field] === undefined) {
      report.record("task", [{ field, outcome: "lost", reason: "detailsUnreadable" }], item)
    }
  }
}

type StepTarget = {
  rowId: string
  /** Identifier under which the row knows the task. */
  taskId: string
  /** Rows of steps that this account knows under another identifier. */
  recognised: ReadonlyMap<string, string>
  spaceId: string | null
  revived: boolean
  /** Imported steps still under their task. */
  rows: TaskRow[]
  isNew: boolean
  /** Same task under another identifier, whose steps may have changed theirs too. */
  hasNewIdentifier: boolean
}

function stepsOf(row: TaskRow, children: readonly TaskRow[]): TaskRow[] {
  const taskKey = sourceKey(row.source?.id ?? "")
  return children.filter((child) => child.source?.extra?.task === taskKey)
}

function findStep(
  item: GraphChecklistItem,
  title: string,
  steps: readonly TaskRow[],
  { recognised, hasNewIdentifier: byTitle }: StepTarget,
) {
  const sameId = steps.find((row) => row.source?.id === item.id || row.id === recognised.get(item.id))
  return sameId ?? (byTitle ? steps.find((row) => row.title === title) : undefined)
}

/** A step that came in with its task keeps the identifier it has. */
function stepSource(source: ImportSource, { taskId, recognised }: StepTarget, row?: TaskRow): ImportSource {
  const task = sourceKey(taskId)
  const isTheirs = row?.source?.extra?.task === task && recognised.get(source.id) === row.id
  return { ...source, id: isTheirs && row.source ? row.source.id : source.id, extra: { ...source.extra, task } }
}

function applySteps(incoming: IncomingTask, target: StepTarget, context: TaskContext, writes: Writes): void {
  const { task, listName } = incoming
  const { stamps, report, index, mapping } = context
  if (task.checklistItems === undefined) return
  const unmatched = new Set(target.rows)
  let position = target.rows.reduce((last, row) => Math.max(last, row.position), -1) + 1
  for (const item of task.checklistItems) {
    const { values, fields } = mapStep(item, task, mapping)
    report.steps.read += 1
    report.record("step", fields, {
      list: listName,
      title: `${task.title ?? ""} › ${values.title}`,
      taskId: target.rowId,
    })
    const isKnown = index.steps.has(stepKey(sourceKey(target.taskId), item.id))
    const row = findStep(item, values.title, [...unmatched], target)
    if (row) {
      unmatched.delete(row)
      const { createdAt: _, source: read, ...content } = values
      const source = stepSource(read, target, row)
      if (row.deletedAt === null)
        tallyUpdate(updateRow(row, content, source, { stamps }), row, incoming, context, writes)
      else if (target.revived) {
        writes.updates.push({
          id: row.id,
          changes: reviveRow(row, { ...content, ...forgottenPlace(row) }, source, stamps),
        })
        report.steps.created += 1
      } else report.steps.skipped += 1
    } else if (isKnown && !target.isNew) {
      // Turned into a task of its own, or moved under another one.
      report.steps.unchanged += 1
    } else {
      const freeId = rowIdFor("step", target.spaceId, task.id, item.id)
      const id = isKnown ? newIdLike(freeId) : freeId
      const place = { id, parentId: target.rowId, projectId: null, spaceId: target.spaceId, position }
      writes.inserts.push(newRow({ ...values, source: stepSource(values.source, target) }, place, stamps.imported))
      report.steps.created += 1
      position += 1
    }
  }
  for (const row of unmatched) {
    if (row.deletedAt !== null || wasTouchedInTickleaf(row, "parentId")) continue
    writes.updates.push({ id: row.id, changes: deletion(row, stamps) })
    report.steps.deleted += 1
  }
}

function keptChange(row: TaskRow, listName: string, fields: string[], reason: KeptChange["reason"]): KeptChange {
  return { list: listName, title: row.title, taskId: row.id, value: null, fields, reason }
}

function tallyUpdate(
  { changes, kept }: RowUpdate<Partial<NewTaskRow>>,
  row: TaskRow,
  { listName }: IncomingTask,
  { report }: TaskContext,
  writes: Writes,
): void {
  const tally = row.parentId !== null && row.source?.extra?.list === undefined ? report.steps : report.tasks
  if (changes) writes.updates.push({ id: row.id, changes })
  tally[changes ? "updated" : "unchanged"] += 1
  if (kept.length > 0) report.kept.push(keptChange(row, listName, kept, "changedInTickleaf"))
}

/** A task cannot cross from one log to another by changing its list. */
function placeFor(row: TaskRow, { placement }: IncomingTask): Partial<TaskPlace> {
  if (placement.removed || row.parentId !== null || row.spaceId !== placement.spaceId) return {}
  return { projectId: placement.projectId }
}

/** Emptying the due date of a task must also empty the time that goes with it. */
function withoutLonelyTime(content: Omit<MappedTask, "createdAt" | "source">, row: TaskRow) {
  return content.due === null && row.dueTime !== null ? { ...content, dueTime: null, dueTimeZone: null } : content
}

type Applying = {
  incoming: IncomingTask
  mapped: MappedTask
  context: TaskContext
  writes: Writes
  /** Tasks whose reminder was changed in Tickleaf, apart from their row. */
  ownReminders: ReadonlySet<string>
}

function reportSkipped({ incoming, mapped, context }: Applying, row: TaskRow | null, reason: KeptChange["reason"]) {
  const { report } = context
  report.tasks.skipped += 1
  const item = { list: incoming.listName, title: row?.title ?? mapped.title, taskId: row?.id ?? null, value: null }
  report.kept.push({ ...item, fields: [], reason })
}

function updateTask(
  { incoming, mapped, context, writes, ownReminders }: Applying,
  row: TaskRow,
  steps: readonly TaskRow[],
) {
  const { createdAt: _, source, ...content } = mapped
  const values = { ...withoutLonelyTime(content, row), ...placeFor(row, incoming) }
  tallyUpdate(
    updateRow(row, values, source, {
      stamps: context.stamps,
      changedApart: ownReminders.has(row.id) ? ["reminderAt"] : [],
    }),
    row,
    incoming,
    context,
    writes,
  )
  const hasNewIdentifier = row.source?.id !== source.id
  const target = { spaceId: row.spaceId, revived: false, isNew: false, hasNewIdentifier }
  applySteps(incoming, { ...target, ...knownSteps(row, steps, source, incoming, context) }, context, writes)
  return { rowId: row.id, spaceId: row.spaceId, revived: false, incoming }
}

function knownSteps(
  row: TaskRow,
  children: readonly TaskRow[],
  { id: taskId }: ImportSource,
  { task }: IncomingTask,
  { mapping }: TaskContext,
) {
  const recognised = recogniseSteps(task, row, children, mapping)
  const found = new Set(recognised.values())
  const imported = new Set(stepsOf(row, children))
  return {
    rowId: row.id,
    taskId,
    recognised,
    rows: children.filter((step) => imported.has(step) || found.has(step.id)),
  }
}

/** Where I had put a task goes with my deletion of it. In a shared list, nothing tells who had put it there. */
function forgottenPlace({ spaceId, parentId, position }: TaskRow): Partial<TaskRow> {
  return spaceId === null ? { position, ...(parentId === null ? { sectionId: null } : {}) } : {}
}

function reviveTask({ incoming, mapped, context, writes }: Applying, row: TaskRow, steps: readonly TaskRow[]) {
  const { createdAt: _, source, ...content } = mapped
  const values = {
    ...content,
    ...forgottenPlace(row),
    dueTime: null,
    dueTimeZone: null,
    ...placeFor(row, incoming),
  }
  writes.updates.push({ id: row.id, changes: reviveRow(row, values, source, context.stamps) })
  context.report.tasks.created += 1
  const target = { spaceId: row.spaceId, revived: true, isNew: false, hasNewIdentifier: false }
  applySteps(incoming, { ...target, ...knownSteps(row, steps, source, incoming, context) }, context, writes)
  return { rowId: row.id, spaceId: row.spaceId, revived: true, incoming }
}

function createTask({ incoming, mapped, context, writes }: Applying, rowId: string) {
  const { projectId, spaceId } = incoming.placement
  const { lastTaskPositions } = context.index
  // The rank whenever possible: two relatives who import one list then have the same positions.
  const position = Math.max(incoming.rank, (lastTaskPositions.get(projectId) ?? -1) + 1)
  lastTaskPositions.set(projectId, position)
  const place = { id: rowId, projectId, spaceId, position }
  writes.inserts.push(newRow(mapped, place, context.stamps.imported))
  context.report.tasks.created += 1
  const target = { rowId, taskId: incoming.task.id, spaceId, revived: false, isNew: true, hasNewIdentifier: false }
  applySteps(incoming, { ...target, recognised: new Map(), rows: [] }, context, writes)
  return { rowId, spaceId, revived: false, incoming }
}

/** Key of the list for a row of a space, whose members must not learn from which other list a task came. */
function listKeyFor(row: TaskRow, read: ImportSource, { placement }: IncomingTask, index: ImportIndex) {
  const known = row.source?.extra?.list
  // Without a place, the list is archived or was merged: the row says better where it comes from.
  const isItsList = placement.projectId === null || row.projectId === placement.projectId
  if (known === OTHER_LIST || !isItsList) return OTHER_LIST
  const isAdopted = row.source?.id !== read.id && !index.foreign.has(read.id)
  return isAdopted ? read.extra?.list : (known ?? read.extra?.list)
}

/** The members of a space only receive what they may read. */
function readableByAll(
  read: ImportSource,
  incoming: IncomingTask,
  row: TaskRow | undefined,
  { index }: TaskContext,
): ImportSource {
  const { isShared, placement } = incoming
  const { projectId, spaceId } = row?.deletedAt === null ? row : placement
  if (spaceId === null) return read
  const source = sourceForSpace(read, isShared && projectId === placement.projectId)
  if (!row || row.spaceId !== spaceId) return source
  const list = listKeyFor(row, read, incoming, index)
  const id = index.foreign.has(read.id) && row.source ? row.source.id : read.id
  return { ...source, id, extra: { ...source.extra, ...(list ? { list } : {}) } }
}

/** What becomes of one task. Null when it was deleted in Tickleaf and stays so. */
function applyTask(applying: Applying, row: TaskRow | undefined, steps: readonly TaskRow[], rowId: string) {
  const { incoming, mapped, context } = applying
  const { placement } = incoming
  if (row?.deletedAt === null) return updateTask(applying, row, steps)
  const isWanted = context.restoreDeleted || (row !== undefined && changedAfterDeletion(row, mapped.source))
  if (placement.removed) reportSkipped(applying, row ?? null, "listRemovedInTickleaf")
  else if (!row) return createTask(applying, rowId)
  else if (!isWanted) reportSkipped(applying, row, "deletedInTickleaf")
  // Its list was shared since: the task cannot follow it into another log, so it is created there.
  else if (row.spaceId !== placement.spaceId) return createTask(applying, rowId)
  else return reviveTask(applying, row, steps)
  return null
}

/** Saves some tasks with their steps. Everything happens in one transaction, so nothing can change in between. */
export async function applyTasks(db: Db, chunk: readonly IncomingTask[], context: TaskContext): Promise<AppliedTask[]> {
  const { index, stamps, mapping, report } = context
  const refs = chunk.map(({ task }) => index.tasks.get(task.id))
  const knownIds = refs.flatMap((ref) => ref?.id ?? [])
  const rows = new Map((await rowsWhereIn(db, "id", knownIds)).map((row) => [row.id, row]))
  const ownReminders = await tasksWithOwnReminder(db, [...rows.values()])
  const steps = byParent(await rowsWhereIn(db, "parentId", knownIds))
  const writes: Writes = { inserts: [], updates: [] }
  const applied: AppliedTask[] = []
  for (const [position, incoming] of chunk.entries()) {
    const { task, listId, placement } = incoming
    const { values, fields } = mapTask(task, listId, mapping)
    const row = rows.get(refs[position]?.id ?? "")
    const mapped = { ...values, source: readableByAll(values.source, incoming, row, context) }
    const newRowId = rowIdFor("task", placement.spaceId, task.id)
    const isElsewhere = row !== undefined && row.deletedAt !== null && row.spaceId !== placement.spaceId
    const rowId = isElsewhere ? newIdLike(newRowId) : newRowId
    report.tasks.read += 1
    const result = applyTask(
      { incoming, mapped, context, writes, ownReminders },
      row,
      steps.get(row?.id ?? "") ?? [],
      rowId,
    )
    recordTask({ incoming, rowId: result?.rowId ?? row?.id ?? null }, fields, report)
    if (result) applied.push(result)
  }
  await write(db, writes, stamps, new Map(applied.map(({ rowId, spaceId }) => [rowId, spaceId])))
  return applied
}

/** Marked as read from the source: nobody deleted it here, so what a relative did to it can still bring it back. */
function deletion(row: TaskRow, { imported }: ImportStamps): Partial<NewTaskRow> {
  const settled = { ...row.source?.settled, deletedAt: { clock: imported } }
  return {
    deletedAt: imported,
    source: row.source && { ...row.source, settled },
    updatedAt: imported > row.updatedAt ? imported : row.updatedAt,
    syncVersion: null,
    clocks: { ...row.clocks, deletedAt: imported, source: imported },
  }
}

async function tasksWithOwnFiles(db: Db, ids: readonly string[]): Promise<Set<string>> {
  const found = new Set<string>()
  for (const chunk of chunksOf(ids, LOOKUP_SIZE)) {
    const rows = await db
      .select({ id: attachments.id, taskId: attachments.taskId })
      .from(attachments)
      .where(and(inArray(attachments.taskId, chunk), isNull(attachments.deletedAt)))
    for (const { id, taskId } of rows) if (!isImportedId(id)) found.add(taskId)
  }
  return found
}

async function listKeysOfProjects(db: Db, rows: readonly TaskRow[]): Promise<Map<string, string>> {
  const ids = [...new Set(rows.flatMap(({ projectId }) => projectId ?? []))]
  const found = await db
    .select({ id: projects.id, source: projects.source })
    .from(projects)
    .where(inArray(projects.id, ids))
  return new Map(found.flatMap(({ id, source }) => (source ? [[id, sourceKey(source.id)] as const] : [])))
}

/** Deletes tasks that Microsoft no longer has, except those that the person has worked on in Tickleaf. */
export async function deleteTasks(db: Db, refs: readonly RowRef[], { stamps, report }: TaskContext): Promise<void> {
  const ids = refs.map((ref) => ref.id)
  const rows = await rowsWhereIn(db, "id", ids)
  const steps = byParent(await rowsWhereIn(db, "parentId", ids))
  const withFiles = await tasksWithOwnFiles(db, ids)
  const listKeys = await listKeysOfProjects(db, rows)
  const updates: Writes["updates"] = []
  for (const row of rows) {
    if (row.deletedAt !== null) continue
    const living = (steps.get(row.id) ?? []).filter((step) => step.deletedAt === null)
    const ownSteps = new Set(stepsOf(row, living))
    const isInItsList = listKeys.get(row.projectId ?? "") === row.source?.extra?.list
    const isTouched =
      withFiles.has(row.id) ||
      wasTouchedInTickleaf(row, isInItsList ? "projectId" : undefined) ||
      living.some((step) => !ownSteps.has(step) || wasTouchedInTickleaf(step, "parentId"))
    if (isTouched) {
      report.kept.push(keptChange(row, "", [], "changedInTickleaf"))
      continue
    }
    for (const gone of [row, ...living]) updates.push({ id: gone.id, changes: deletion(gone, stamps) })
    report.tasks.deleted += 1
    report.steps.deleted += living.length
  }
  await write(db, { inserts: [], updates }, stamps, new Map())
}
