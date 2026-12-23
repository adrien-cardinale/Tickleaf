import { attachments, type Db, type NewTaskRow, type TaskRow, taskOverlays, tasks } from "@tickleaf/db"
import { and, eq, inArray, isNull } from "@tickleaf/db/orm"
import type { Placement } from "./apply-lists"
import type { TodoTask } from "./graph-types"
import type { ImportIndex, RowRef } from "./import-index"
import { type MappedStep, type MappedTask, type MappingContext, mapLink, mapStep, mapTask } from "./map-task"
import {
  changedAfterDeletion,
  type ImportStamps,
  type RowUpdate,
  reviveRow,
  updateRow,
  wasTouchedInTickleaf,
} from "./reconcile"
import type { KeptChange, ReportBuilder } from "./report"
import { isImportedId, rowIdFor } from "./source-ids"

/** 27 columns a row: SQLite takes 32,766 values in one statement. */
const INSERT_SIZE = 400
const LOOKUP_SIZE = 1000

export type IncomingTask = { task: TodoTask; listId: string; listName: string; placement: Placement }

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

function recordTask({ task, listName }: IncomingTask, mapped: ReturnType<typeof mapTask>, report: ReportBuilder) {
  const item = { list: listName, title: task.title ?? "", taskId: rowIdFor("task", task.id) }
  report.record("task", mapped.fields, item)
  for (const resource of task.linkedResources ?? []) report.record("link", mapLink(resource).fields, item)
  if (task.checklistItems === undefined || task.linkedResources === undefined) {
    const field = task.checklistItems === undefined ? "checklistItems" : "linkedResources"
    report.record("task", [{ field, outcome: "lost", reason: "detailsUnreadable" }], item)
  }
}

type StepTarget = { rowId: string; spaceId: string | null; revived: boolean; rows: TaskRow[] }

function applySteps(incoming: IncomingTask, target: StepTarget, context: TaskContext, writes: Writes): void {
  const { task, listName } = incoming
  const { stamps, report, index, mapping } = context
  if (task.checklistItems === undefined) return
  const bySource = new Map(target.rows.flatMap((row) => (row.source ? [[row.source.id, row] as const] : [])))
  let position = target.rows.reduce((last, row) => Math.max(last, row.position), -1) + 1
  for (const item of task.checklistItems) {
    const { values, fields } = mapStep(item, task, mapping)
    const id = rowIdFor("step", task.id, item.id)
    report.steps.read += 1
    report.record("step", fields, {
      list: listName,
      title: `${task.title ?? ""} › ${values.title}`,
      taskId: target.rowId,
    })
    const row = bySource.get(item.id)
    bySource.delete(item.id)
    if (row) {
      const { createdAt: _, source, ...content } = values
      if (row.deletedAt === null)
        tallyUpdate(updateRow(row, content, source, { stamps }), row, incoming, context, writes)
      else if (target.revived) {
        writes.updates.push({ id: row.id, changes: reviveRow(row, content, source, stamps) })
        report.steps.created += 1
      } else report.steps.skipped += 1
    } else if (index.rowIds.has(id)) {
      // Turned into a task of its own, or moved under another one.
      report.steps.unchanged += 1
    } else {
      const place = { id, parentId: target.rowId, projectId: null, spaceId: target.spaceId, position }
      writes.inserts.push(newRow(values, place, stamps.imported))
      report.steps.created += 1
      position += 1
    }
  }
  for (const row of bySource.values()) {
    if (row.deletedAt !== null || wasTouchedInTickleaf(row)) continue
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

function applyExisting(
  row: TaskRow,
  incoming: IncomingTask,
  mapped: MappedTask,
  context: TaskContext,
  writes: Writes,
): { applied: boolean; revived: boolean } {
  const { stamps, report, restoreDeleted } = context
  const { createdAt: _, source, ...content } = mapped
  if (row.deletedAt === null) {
    const values = { ...withoutLonelyTime(content, row), ...placeFor(row, incoming) }
    tallyUpdate(updateRow(row, values, source, { stamps }), row, incoming, context, writes)
    return { applied: true, revived: false }
  }
  if (!restoreDeleted && (incoming.placement.removed || !changedAfterDeletion(row, source))) {
    const reason = incoming.placement.removed ? "listRemovedInTickleaf" : "deletedInTickleaf"
    report.tasks.skipped += 1
    report.kept.push(keptChange(row, incoming.listName, [], reason))
    return { applied: false, revived: false }
  }
  const values = { ...content, dueTime: null, dueTimeZone: null, ...placeFor(row, incoming) }
  writes.updates.push({ id: row.id, changes: reviveRow(row, values, source, stamps) })
  report.tasks.created += 1
  return { applied: true, revived: true }
}

/** Saves some tasks with their steps. Everything happens in one transaction, so nothing can change in between. */
export async function applyTasks(db: Db, chunk: readonly IncomingTask[], context: TaskContext): Promise<AppliedTask[]> {
  const { index, stamps, mapping, report } = context
  const refs = chunk.map(({ task }) => index.tasks.get(task.id))
  const knownIds = refs.flatMap((ref) => ref?.id ?? [])
  const rows = new Map((await rowsWhereIn(db, "id", knownIds)).map((row) => [row.id, row]))
  const steps = byParent(await rowsWhereIn(db, "parentId", knownIds))
  const writes: Writes = { inserts: [], updates: [] }
  const spaces = new Map<string, string | null>()
  const applied: AppliedTask[] = []
  for (const [position, incoming] of chunk.entries()) {
    const { task, listId, listName, placement } = incoming
    const mapped = mapTask(task, listId, mapping)
    report.tasks.read += 1
    recordTask(incoming, mapped, report)
    const row = rows.get(refs[position]?.id ?? "")
    if (row) {
      const { applied: isApplied, revived } = applyExisting(row, incoming, mapped.values, context, writes)
      if (!isApplied) continue
      spaces.set(row.id, row.spaceId)
      applySteps(
        incoming,
        { rowId: row.id, spaceId: row.spaceId, revived, rows: steps.get(row.id) ?? [] },
        context,
        writes,
      )
      applied.push({ rowId: row.id, spaceId: row.spaceId, revived, incoming })
      continue
    }
    if (placement.removed) {
      report.tasks.skipped += 1
      const item = { list: listName, title: mapped.values.title, taskId: null, value: null }
      report.kept.push({ ...item, fields: [], reason: "listRemovedInTickleaf" })
      continue
    }
    const { projectId, spaceId } = placement
    const id = rowIdFor("task", task.id)
    writes.inserts.push(
      newRow(mapped.values, { id, projectId, spaceId, position: index.nextTaskPosition }, stamps.imported),
    )
    index.nextTaskPosition += 1
    spaces.set(id, spaceId)
    report.tasks.created += 1
    applySteps(incoming, { rowId: id, spaceId, revived: false, rows: [] }, context, writes)
    applied.push({ rowId: id, spaceId, revived: false, incoming })
  }
  await write(db, writes, stamps, spaces)
  return applied
}

function deletion(row: TaskRow, { imported }: ImportStamps): Partial<NewTaskRow> {
  return {
    deletedAt: imported,
    updatedAt: imported > row.updatedAt ? imported : row.updatedAt,
    syncVersion: null,
    clocks: { ...row.clocks, deletedAt: imported },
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

/** Deletes tasks that Microsoft no longer has, except those that the person has worked on in Tickleaf. */
export async function deleteTasks(db: Db, refs: readonly RowRef[], { stamps, report }: TaskContext): Promise<void> {
  const ids = refs.map((ref) => ref.id)
  const rows = await rowsWhereIn(db, "id", ids)
  const steps = byParent(await rowsWhereIn(db, "parentId", ids))
  const withFiles = await tasksWithOwnFiles(db, ids)
  const updates: Writes["updates"] = []
  for (const row of rows) {
    const living = (steps.get(row.id) ?? []).filter((step) => step.deletedAt === null)
    if (row.deletedAt !== null) continue
    if (withFiles.has(row.id) || [row, ...living].some(wasTouchedInTickleaf)) {
      report.kept.push(keptChange(row, "", [], "changedInTickleaf"))
      continue
    }
    for (const gone of [row, ...living]) updates.push({ id: gone.id, changes: deletion(gone, stamps) })
    report.tasks.deleted += 1
    report.steps.deleted += living.length
  }
  await write(db, { inserts: [], updates }, stamps, new Map())
}
