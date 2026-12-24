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
import { type Db, type TaskRow, taskOverlays, tasks } from "@tickleaf/db"
import { and, desc, eq, inArray, isNotNull, isNull, lte, max, or, type SQL } from "@tickleaf/db/orm"
import { labels } from "@/lib/labels"
import { deviceTimeZone, newId, nowIso, touched } from "./clock"
import { changesTo, hasPersonalValue, isEmptyPatch, newOverlay, saveOverlay, splitPatch } from "./personal-fields"
import { type Relocation, relocateTask } from "./relocation"
import { insertAmongSiblings, positionChanges } from "./reordering"
import { ownMemberIn, spaceOfNewTask, spaceOfProject } from "./spaces-of-rows"
import { undoRelocation } from "./undo-relocation"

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

type StoredTaskPatch = TaskPatch & Partial<Pick<TaskRow, "dueTimeZone" | "completedAt" | "completedBy" | "deletedAt">>

/** A task as it was before a change, with what an undo needs: the fields that changed, or its new copy elsewhere. */
export type TaskSnapshot = Task & { changed?: string[]; relocation?: Relocation }

/** The id a task answers to after the change that returned this snapshot. */
export function idAfterChange({ id, relocation }: TaskSnapshot): string {
  return relocation?.tasks.find(([from]) => from === id)?.[1] ?? id
}

const notDeleted = isNull(tasks.deletedAt)

function alive(condition: SQL | undefined): SQL | undefined {
  return and(notDeleted, condition)
}

export async function listAllTasks(db: Db): Promise<Task[]> {
  return db.select().from(tasks).where(notDeleted)
}

/** Every task of mine that must not ring, the deleted ones included. Shared tasks keep their reminder elsewhere. */
export async function listTaskIdsWithoutReminder(db: Db): Promise<string[]> {
  const isSilent = or(isNull(tasks.reminderAt), isNotNull(tasks.completedAt), isNotNull(tasks.deletedAt))
  const rows = await db
    .select({ id: tasks.id })
    .from(tasks)
    .where(and(isNull(tasks.spaceId), isSilent))
  return rows.map(({ id }) => id)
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

async function getTaskRow(db: Db, id: string): Promise<TaskRow | null> {
  const [task] = await db
    .select()
    .from(tasks)
    .where(alive(eq(tasks.id, id)))
  return task ?? null
}

export function getTask(db: Db, id: string): Promise<Task | null> {
  return getTaskRow(db, id)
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
  const spaceId = await spaceOfNewTask(db, input)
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
    createdBy: await ownMemberIn(db, spaceId),
    completedBy: null,
    spaceId,
    source: null,
    createdAt: timestamp,
    updatedAt: timestamp,
  }
  await db.insert(tasks).values(task)
  if (task.spaceId !== null && hasPersonalValue(task)) {
    await db.insert(taskOverlays).values(newOverlay(task.id, task, timestamp))
  }
  return task
}

export async function createSubtask(db: Db, parentId: string, title: string): Promise<Task> {
  return createTask(db, { title, due: null, projectId: null, parentId })
}

async function requireTask(db: Db, id: string): Promise<TaskRow> {
  const task = await getTaskRow(db, id)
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

async function withCompletedBy(db: Db, { spaceId }: TaskRow, changes: StoredTaskPatch): Promise<StoredTaskPatch> {
  if (spaceId === null || changes.completedAt === undefined || changes.completedBy !== undefined) return changes
  return { ...changes, completedBy: changes.completedAt === null ? null : await ownMemberIn(db, spaceId) }
}

// On a shared task, a change of personal fields alone leaves the row untouched for the other members.
async function writeTask(db: Db, previous: TaskRow, patch: StoredTaskPatch, stamp = touched()): Promise<TaskSnapshot> {
  const changes = await withCompletedBy(db, previous, changesTo(previous, patch))
  const snapshot = { ...previous, changed: Object.keys(changes) }
  const { personal, shared } = splitPatch(changes)
  const onlyPersonal = previous.spaceId !== null && isEmptyPatch(shared)
  if (onlyPersonal && isEmptyPatch(personal)) return snapshot
  await db
    .update(tasks)
    .set({ ...changes, ...(onlyPersonal ? {} : stamp) })
    .where(eq(tasks.id, previous.id))
  if (previous.spaceId !== null && !isEmptyPatch(personal)) await saveOverlay(db, previous.id, personal)
  return snapshot
}

export async function updateTask(db: Db, id: string, patch: TaskPatch): Promise<TaskSnapshot> {
  const previous = await requireTask(db, id)
  const checked = checkedPatch(previous, patch)
  if (patch.projectId === undefined || patch.projectId === previous.projectId) return writeTask(db, previous, checked)
  const spaceId = await spaceOfProject(db, patch.projectId)
  if (spaceId === previous.spaceId) return writeTask(db, previous, checked)
  return { ...previous, relocation: await relocateTask(db, previous, spaceId, checked) }
}

// A task that changes space takes its subtasks along: those selected with it must come after it, and are done by then.
async function parentsFirst(db: Db, ids: readonly string[]): Promise<string[]> {
  const selected = new Set(ids)
  const rows = await db
    .select({ id: tasks.id, parentId: tasks.parentId })
    .from(tasks)
    .where(inArray(tasks.id, [...ids]))
  const followers = new Set(rows.filter((row) => selected.has(row.parentId ?? "")).map((row) => row.id))
  return [...ids.filter((id) => !followers.has(id)), ...ids.filter((id) => followers.has(id))]
}

export async function updateTasks(db: Db, ids: readonly string[], patch: TaskPatch): Promise<TaskSnapshot[]> {
  const previous: TaskSnapshot[] = []
  const relocated = new Set<string>()
  for (const id of patch.projectId === undefined ? ids : await parentsFirst(db, ids)) {
    if (relocated.has(id)) continue
    const snapshot = await updateTask(db, id, patch)
    for (const [from] of snapshot.relocation?.tasks ?? []) relocated.add(from)
    previous.push(snapshot)
  }
  return previous
}

/** Repeats the tasks, or stops when rule is null. A task moves to the first day named by a new rule. */
export async function setRecurrence(
  db: Db,
  ids: readonly string[],
  rule: RecurrenceRule | null,
  today: IsoDate = todayIso(),
): Promise<TaskSnapshot[]> {
  const previous: TaskSnapshot[] = []
  for (const id of ids) {
    const task = await requireTask(db, id)
    const patch = rule === null ? { recurrence: null } : { recurrence: rule, due: dueForRule(task, rule, today) }
    previous.push(await updateTask(db, id, patch))
  }
  return previous
}

export async function setFocus(db: Db, ids: readonly string[], focusDate: IsoDate | null): Promise<TaskSnapshot[]> {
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

async function markSubtasks(db: Db, parentId: string, completedAt: string | null): Promise<TaskSnapshot[]> {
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
  return previous.map((task) => ({ ...task, changed: ["completedAt"] }))
}

export async function completeTask(db: Db, id: string, today: IsoDate = todayIso()): Promise<TaskSnapshot[]> {
  const previous = await requireTask(db, id)
  const repeated = repeatedPatch(previous, today)
  if (repeated !== null) {
    return [await writeTask(db, previous, repeated), ...(await markSubtasks(db, id, null))]
  }
  const timestamp = nowIso()
  const completed = await writeTask(db, previous, { completedAt: timestamp }, touched(timestamp))
  return [completed, ...(await markSubtasks(db, id, timestamp))]
}

export async function reopenTask(db: Db, id: string): Promise<TaskSnapshot> {
  return writeTask(db, await requireTask(db, id), { completedAt: null })
}

async function isOpen(db: Db, id: string): Promise<boolean> {
  const task = await getTask(db, id)
  return task !== null && task.completedAt === null
}

export async function completeTasks(
  db: Db,
  ids: readonly string[],
  today: IsoDate = todayIso(),
): Promise<TaskSnapshot[]> {
  const previous: TaskSnapshot[] = []
  for (const id of ids) {
    if (await isOpen(db, id)) previous.push(...(await completeTask(db, id, today)))
  }
  return previous
}

export async function reopenTasks(db: Db, ids: readonly string[]): Promise<TaskSnapshot[]> {
  const previous: TaskSnapshot[] = []
  for (const id of ids) {
    const task = await getTask(db, id)
    if (task !== null && task.completedAt !== null) previous.push(await reopenTask(db, id))
  }
  return previous
}

export async function deleteTask(db: Db, id: string): Promise<TaskSnapshot[]> {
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
  return previous.map((task) => ({ ...task, changed: ["deletedAt"] }))
}

export async function deleteTasks(db: Db, ids: readonly string[]): Promise<TaskSnapshot[]> {
  const previous: TaskSnapshot[] = []
  for (const id of ids) previous.push(...(await deleteTask(db, id)))
  return previous
}

export async function rescheduleOverdue(db: Db, now: Date): Promise<TaskSnapshot[]> {
  const dueByToday = alive(and(isNull(tasks.completedAt), isNotNull(tasks.due), lte(tasks.due, todayIso(now))))
  const candidates = await db.select().from(tasks).where(dueByToday)
  const stamp = touched()
  const previous: TaskSnapshot[] = []
  for (const task of candidates.filter((candidate) => isOverdue(candidate, now))) {
    const patch = withAnchorChecked(task, withDueMoved(task, rescheduledToToday(task, now)))
    previous.push(await writeTask(db, task, patch, stamp))
  }
  return previous
}

const BOOKKEEPING_FIELDS = ["id", "createdAt", "updatedAt", "syncVersion", "spaceId", "clocks", "changed", "relocation"]

function restoredFields({ changed, ...snapshot }: TaskSnapshot): StoredTaskPatch {
  const kept = Object.entries(snapshot).filter(([field]) =>
    changed ? changed.includes(field) : !BOOKKEEPING_FIELDS.includes(field),
  )
  return Object.fromEntries(kept) as StoredTaskPatch
}

async function insertAgain(db: Db, { changed: _, relocation: __, ...task }: TaskSnapshot): Promise<void> {
  // The rows of a shared list leave the device when its owner leaves the space: nothing to bring back then.
  if (task.spaceId === null) await db.insert(tasks).values({ ...task, deletedAt: null, ...touched() })
}

export async function restoreTask(db: Db, snapshot: TaskSnapshot): Promise<void> {
  if (snapshot.relocation) return undoRelocation(db, snapshot.relocation)
  const [current] = await db.select().from(tasks).where(eq(tasks.id, snapshot.id))
  if (!current) return insertAgain(db, snapshot)
  await writeTask(db, current, { ...restoredFields(snapshot), deletedAt: null })
}

export async function restoreTasks(db: Db, snapshots: readonly TaskSnapshot[]): Promise<void> {
  for (const snapshot of snapshots) await restoreTask(db, snapshot)
}
