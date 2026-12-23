import {
  type DatedTask,
  DEFAULT_PRIORITY,
  type DueTime,
  dueForRule,
  type IsoDate,
  isDueTime,
  isOverdue,
  isSameCadence,
  movedReminder,
  nextRepetition,
  type Place,
  type Priority,
  type Recurrence,
  type RecurrenceRule,
  type RemindedTask,
  recurrenceRule,
  rescheduledToToday,
  type Task,
  type TaskLink,
  todayIso,
} from "@tickleaf/core"
import { type Db, tasks } from "@tickleaf/db"
import { and, desc, eq, inArray, isNotNull, isNull, lte, max, or, type SQL } from "@tickleaf/db/orm"
import { labels } from "@/lib/labels"
import { deviceTimeZone, newId, nowIso, touched } from "./clock"
import { insertAmongSiblings, positionChanges } from "./reordering"

export type NewTask = {
  title: string
  description?: string
  due: IsoDate | null
  dueTime?: DueTime | null
  priority?: Priority
  projectId: string | null
  sectionId?: string | null
  parentId?: string | null
  recurrence?: Recurrence | null
  place?: Place | null
  focusDate?: IsoDate | null
  labels?: string[]
  links?: TaskLink[]
  assigneeId?: string | null
}

export type TaskPatch = Partial<
  Pick<
    Task,
    | "title"
    | "description"
    | "due"
    | "dueTime"
    | "reminderAt"
    | "recurrence"
    | "place"
    | "priority"
    | "projectId"
    | "sectionId"
    | "focusDate"
    | "labels"
    | "links"
    | "assigneeId"
  >
>

type StoredTaskPatch = TaskPatch & Partial<Pick<Task, "dueTimeZone">>

const notDeleted = isNull(tasks.deletedAt)

function alive(condition: SQL | undefined): SQL | undefined {
  return and(notDeleted, condition)
}

export async function listAllTasks(db: Db): Promise<Task[]> {
  return db.select().from(tasks).where(notDeleted)
}

export async function listOpenTasks(db: Db): Promise<Task[]> {
  return db
    .select()
    .from(tasks)
    .where(alive(isNull(tasks.completedAt)))
}

export async function listCompletedTasks(db: Db): Promise<Task[]> {
  return db
    .select()
    .from(tasks)
    .where(alive(isNotNull(tasks.completedAt)))
    .orderBy(desc(tasks.completedAt))
}

export async function getTask(db: Db, id: string): Promise<Task | null> {
  const [task] = await db
    .select()
    .from(tasks)
    .where(alive(eq(tasks.id, id)))
  return task ?? null
}

async function nextPosition(db: Db): Promise<number> {
  const [row] = await db.select({ value: max(tasks.position) }).from(tasks)
  return (row?.value ?? -1) + 1
}

function checkedDueTime(due: IsoDate | null, dueTime: DueTime | null): DueTime | null {
  if (dueTime === null) return null
  if (!isDueTime(dueTime)) throw new Error(labels.errors.invalidDueTime(dueTime))
  if (due === null) throw new Error(labels.errors.dueTimeWithoutDate)
  return dueTime
}

function zonedDueTime(due: IsoDate | null, dueTime: DueTime | null): Pick<Task, "dueTime" | "dueTimeZone"> {
  const checked = checkedDueTime(due, dueTime)
  return { dueTime: checked, dueTimeZone: checked === null ? null : deviceTimeZone() }
}

function withDueTimeChecked(previous: Task, patch: TaskPatch): StoredTaskPatch {
  const due = patch.due === undefined ? previous.due : patch.due
  if (patch.dueTime !== undefined) return { ...patch, ...zonedDueTime(due, patch.dueTime) }
  return due === null ? { ...patch, dueTime: null, dueTimeZone: null } : patch
}

export async function createTask(db: Db, input: NewTask): Promise<Task> {
  const timestamp = nowIso()
  const task: Task = {
    id: newId(),
    title: input.title,
    description: input.description ?? "",
    due: input.due,
    ...zonedDueTime(input.due, input.dueTime ?? null),
    reminderAt: null,
    recurrence: input.recurrence ?? null,
    place: input.place ?? null,
    priority: input.priority ?? DEFAULT_PRIORITY,
    projectId: input.projectId,
    sectionId: input.projectId === null ? null : (input.sectionId ?? null),
    parentId: input.parentId ?? null,
    position: await nextPosition(db),
    completedAt: null,
    focusDate: input.focusDate ?? null,
    labels: input.labels ?? [],
    links: input.links ?? [],
    assigneeId: input.assigneeId ?? null,
    spaceId: null,
    source: null,
    createdAt: timestamp,
    updatedAt: timestamp,
  }
  await db.insert(tasks).values(task)
  return task
}

export async function createSubtask(db: Db, parentId: string, title: string): Promise<Task> {
  return createTask(db, { title, due: null, projectId: null, parentId })
}

async function requireTask(db: Db, id: string): Promise<Task> {
  const task = await getTask(db, id)
  if (!task) throw new Error(labels.errors.taskNotFound(id))
  return task
}

function withDueMoved(previous: Task, next: DatedTask): RemindedTask {
  return { ...next, reminderAt: movedReminder(previous, next) }
}

function withReminderFollowingDue(previous: Task, patch: StoredTaskPatch): StoredTaskPatch {
  const movesDue = patch.due !== undefined || patch.dueTime !== undefined
  if (!movesDue || patch.reminderAt !== undefined) return patch
  const next = {
    due: patch.due === undefined ? previous.due : patch.due,
    dueTime: patch.dueTime === undefined ? previous.dueTime : patch.dueTime,
    dueTimeZone: patch.dueTimeZone === undefined ? previous.dueTimeZone : patch.dueTimeZone,
  }
  return { ...patch, ...withDueMoved(previous, next) }
}

function withSectionCleared(previous: Task, patch: StoredTaskPatch): StoredTaskPatch {
  const movesProject = patch.projectId !== undefined && patch.projectId !== previous.projectId
  return movesProject && patch.sectionId === undefined ? { ...patch, sectionId: null } : patch
}

function recurrenceAfter(previous: Task, patch: TaskPatch): Recurrence | null {
  const recurrence = patch.recurrence === undefined ? previous.recurrence : patch.recurrence
  if (recurrence === null) return null
  const keepsDue = patch.due === undefined || patch.due === previous.due
  const anchorDay = previous.recurrence?.anchorDay
  const keepsAnchor = keepsDue && previous.recurrence !== null && isSameCadence(previous.recurrence, recurrence)
  return keepsAnchor && anchorDay !== undefined
    ? { ...recurrenceRule(recurrence), anchorDay }
    : recurrenceRule(recurrence)
}

function withAnchorChecked(previous: Task, patch: StoredTaskPatch): StoredTaskPatch {
  if (patch.due === undefined && patch.recurrence === undefined) return patch
  return { ...patch, recurrence: recurrenceAfter(previous, patch) }
}

function checkedPatch(previous: Task, patch: TaskPatch): StoredTaskPatch {
  const timed = withDueTimeChecked(previous, patch)
  return withAnchorChecked(previous, withSectionCleared(previous, withReminderFollowingDue(previous, timed)))
}

export async function updateTask(db: Db, id: string, patch: TaskPatch): Promise<Task> {
  const previous = await requireTask(db, id)
  await db
    .update(tasks)
    .set({ ...checkedPatch(previous, patch), ...touched() })
    .where(eq(tasks.id, id))
  return previous
}

export async function updateTasks(db: Db, ids: readonly string[], patch: TaskPatch): Promise<Task[]> {
  const previous: Task[] = []
  for (const id of ids) previous.push(await updateTask(db, id, patch))
  return previous
}

/** Repeats the tasks, or stops when rule is null. A task moves to the first day named by a new rule. */
export async function setRecurrence(
  db: Db,
  ids: readonly string[],
  rule: RecurrenceRule | null,
  today: IsoDate = todayIso(),
): Promise<Task[]> {
  const previous: Task[] = []
  for (const id of ids) {
    const task = await requireTask(db, id)
    const patch = rule === null ? { recurrence: null } : { recurrence: rule, due: dueForRule(task, rule, today) }
    previous.push(await updateTask(db, id, patch))
  }
  return previous
}

export async function setFocus(db: Db, ids: readonly string[], focusDate: IsoDate | null): Promise<Task[]> {
  return updateTasks(db, ids, { focusDate })
}

async function writePositions(db: Db, sequence: readonly Task[]): Promise<void> {
  for (const { id, position } of positionChanges(sequence)) {
    await db
      .update(tasks)
      .set({ position, ...touched() })
      .where(eq(tasks.id, id))
  }
}

function pickInOrder(candidates: readonly Task[], orderedIds: readonly string[]): Task[] {
  const byId = new Map(candidates.map((task) => [task.id, task]))
  return [...new Set(orderedIds)].flatMap((id) => byId.get(id) ?? [])
}

function listKey(task: Task): string {
  return `${task.projectId}/${task.sectionId}`
}

function siblingsOf(ordered: readonly Task[], candidates: readonly Task[]): Task[] {
  const orderedIds = new Set(ordered.map((task) => task.id))
  const lists = new Set(ordered.map(listKey))
  const isOpenSibling = (task: Task) => task.completedAt === null && task.parentId === null && lists.has(listKey(task))
  return candidates.filter((task) => orderedIds.has(task.id) || isOpenSibling(task))
}

export async function reorderTasks(db: Db, orderedIds: readonly string[]): Promise<void> {
  const candidates = await listAllTasks(db)
  const ordered = pickInOrder(candidates, orderedIds)
  await writePositions(db, insertAmongSiblings(ordered, siblingsOf(ordered, candidates)))
}

export async function reorderAmong(db: Db, orderedIds: readonly string[]): Promise<void> {
  await writePositions(db, pickInOrder(await listAllTasks(db), orderedIds))
}

function repeatedPatch(task: Task, today: IsoDate): StoredTaskPatch | null {
  const repetition = task.recurrence === null ? null : nextRepetition(task.due, task.recurrence, today)
  if (repetition === null) return null
  const { due, recurrence } = repetition
  const next = { due, dueTime: task.dueTime, dueTimeZone: task.dueTimeZone }
  return { ...withDueMoved({ ...task, due: task.due ?? today }, next), recurrence, focusDate: null }
}

async function markSubtasks(db: Db, parentId: string, completedAt: string | null): Promise<Task[]> {
  const pending = completedAt === null ? isNotNull(tasks.completedAt) : isNull(tasks.completedAt)
  const previous = await db
    .select()
    .from(tasks)
    .where(alive(and(eq(tasks.parentId, parentId), pending)))
  if (previous.length === 0) return []
  await db
    .update(tasks)
    .set({ completedAt, ...touched() })
    .where(
      inArray(
        tasks.id,
        previous.map((task) => task.id),
      ),
    )
  return previous
}

export async function completeTask(db: Db, id: string, today: IsoDate = todayIso()): Promise<Task[]> {
  const previous = await requireTask(db, id)
  const repeated = repeatedPatch(previous, today)
  if (repeated !== null) {
    await db
      .update(tasks)
      .set({ ...repeated, ...touched() })
      .where(eq(tasks.id, id))
    return [previous, ...(await markSubtasks(db, id, null))]
  }
  const timestamp = nowIso()
  await db
    .update(tasks)
    .set({ completedAt: timestamp, ...touched(timestamp) })
    .where(eq(tasks.id, id))
  return [previous, ...(await markSubtasks(db, id, timestamp))]
}

export async function reopenTask(db: Db, id: string): Promise<Task> {
  const previous = await requireTask(db, id)
  await db
    .update(tasks)
    .set({ completedAt: null, ...touched() })
    .where(eq(tasks.id, id))
  return previous
}

async function isOpen(db: Db, id: string): Promise<boolean> {
  const task = await getTask(db, id)
  return task !== null && task.completedAt === null
}

export async function completeTasks(db: Db, ids: readonly string[], today: IsoDate = todayIso()): Promise<Task[]> {
  const previous: Task[] = []
  for (const id of ids) {
    if (await isOpen(db, id)) previous.push(...(await completeTask(db, id, today)))
  }
  return previous
}

export async function reopenTasks(db: Db, ids: readonly string[]): Promise<Task[]> {
  const previous: Task[] = []
  for (const id of ids) {
    const task = await getTask(db, id)
    if (task !== null && task.completedAt !== null) previous.push(await reopenTask(db, id))
  }
  return previous
}

export async function deleteTask(db: Db, id: string): Promise<Task[]> {
  const previous = await db
    .select()
    .from(tasks)
    .where(alive(or(eq(tasks.id, id), eq(tasks.parentId, id))))
  if (previous.length === 0) return []
  const timestamp = nowIso()
  await db
    .update(tasks)
    .set({ deletedAt: timestamp, ...touched(timestamp) })
    .where(
      inArray(
        tasks.id,
        previous.map((task) => task.id),
      ),
    )
  return previous
}

export async function deleteTasks(db: Db, ids: readonly string[]): Promise<Task[]> {
  const previous: Task[] = []
  for (const id of ids) previous.push(...(await deleteTask(db, id)))
  return previous
}

export async function rescheduleOverdue(db: Db, now: Date): Promise<Task[]> {
  const dueByToday = alive(and(isNull(tasks.completedAt), isNotNull(tasks.due), lte(tasks.due, todayIso(now))))
  const candidates = await db.select().from(tasks).where(dueByToday)
  const previous = candidates.filter((task) => isOverdue(task, now))
  const stamp = touched()
  for (const task of previous) {
    await db
      .update(tasks)
      .set({ ...withAnchorChecked(task, withDueMoved(task, rescheduledToToday(task, now))), ...stamp })
      .where(eq(tasks.id, task.id))
  }
  return previous
}

export async function restoreTask(db: Db, snapshot: Task): Promise<void> {
  const restored = { ...snapshot, deletedAt: null, ...touched() }
  await db.insert(tasks).values(restored).onConflictDoUpdate({ target: tasks.id, set: restored })
}

export async function restoreTasks(db: Db, snapshots: readonly Task[]): Promise<void> {
  for (const snapshot of snapshots) await restoreTask(db, snapshot)
}
