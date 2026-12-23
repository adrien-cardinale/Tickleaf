import {
  COMMON_FIELDS,
  type CommonField,
  type CopiedSection,
  type CopiedTask,
  canonical,
  changedInSource,
  compareStamps,
  createdInSource,
  currentClock,
  EMPTY_CONTENT,
  floorOf,
  fromOtherList,
  fullReadOf,
  isAsRead,
  isoOf,
  isWithheld,
  type ListCopy,
  normalizedText,
  OTHER_LIST,
  parseTime,
  READING_WINDOW,
  type Reads,
  readOf,
  type Stamp,
  stampOf,
  type TaskNode,
  taskTree,
  timeOf,
  withoutEdits,
} from "./list-copy"
import { clockFor, DELETED_BY_SOMEBODY_DELAY, DELETED_IN_SOURCE_DELAY, derivedId, KEPT_DELAY } from "./merge-clocks"
import { type AmbiguousTasks, pairTasks, type TaskPair } from "./task-match"
import type { FieldClocks, ImportSource, Project, SettledValue } from "./types"

/** Write the values with these clocks, as given: they are what settles two merges made at the same moment. */
export type RowPatch<Values> = { id: string; values: Partial<Values>; clocks: FieldClocks }

export type TaskValues = Pick<CopiedTask, CommonField | "dueTimeZone" | "source" | "deletedAt">

export type MergePlan = {
  project: RowPatch<Pick<Project, "name" | "color" | "source">> | null
  sections: CopiedSection[]
  /** Parents before their subtasks. Their ids are the same on every device that adds the same task. */
  create: CopiedTask[]
  /** Rows to add already deleted: without them, an older copy merged later would bring the task back. */
  createDeleted: CopiedTask[]
  patch: RowPatch<TaskValues>[]
  /** Same as patch, for the rows that disappear from the shared list. */
  delete: RowPatch<TaskValues>[]
  /** My ids to the shared ones, for every task of mine that is in the merged list. */
  ids: Map<string, string>
  /** Tasks left apart although they may be one: `mineId` is my id, before the merge. */
  ambiguous: AmbiguousTasks[]
}

type Deletion = { at: number; missing: boolean }

type Side = {
  node: TaskNode
  task: CopiedTask
  parent: CopiedTask | null
  deletion: Deletion | null
  touched: boolean
  touchedBelow: boolean
  /** In my copy, deleted by me: my copy has not seen what happened to the task afterwards. */
  isLeft: boolean
}

type Sides = { shared: Side | null; mine: Side | null }

type Merged = Sides & {
  children: Merged[]
  deletion: Deletion | null
  touched: boolean
  /** My row is still there, but its date is older than the last reading of my list. */
  isStale: boolean
}

type Context = {
  project: Project
  plan: MergePlan
  usedIds: Set<string>
  /** My ids to the shared ones, for the pairs that the person confirmed. */
  confirmed: ReadonlyMap<string, string>
  /** Tasks brought from another list: this one's source knows nothing of them. */
  movedIn: ReadonlySet<string>
  /** My tasks that left my copy: see MergeChoices. */
  movedOut: ReadonlySet<string>
  /** Shared tasks that may be one of those, so that nothing proves that they are gone. */
  spared: Set<string>
  /** The sources of the shared rows as they are stored, without the later readings that vouch for them. */
  stored: ReadonlyMap<string, ImportSource | null>
  /** Repairing a list: every row must have been in the last reading, or have been worked on here. */
  strict: boolean
}

const NEVER = Number.NEGATIVE_INFINITY

const PERSONAL: ReadonlySet<string> = new Set(["reminderAt", "focusDate", "place"])

// Two copies read this close to each other tell nothing about what was deleted in between.
const SAME_READING = 10 * 60_000

type MovedIn = ReadonlySet<string>

function isTouched(task: CopiedTask, movedIn: MovedIn): boolean {
  return task.source === null || movedIn.has(task.id) || COMMON_FIELDS.some((field) => stampOf(task, field).edited)
}

/** Added by a merge: unlike an imported row, it counts from the day the task was created in the source. */
function isAddedByMerge({ createdAt, source }: CopiedTask): boolean {
  const start = parseTime(createdAt)
  return source !== null && timeOf(source.mergedSince) === start && createdInSource({ source }) === start
}

/** Found by a merge, whose clock stays low or is marked, and not made by someone at the time of the deletion. */
function isNobodysDeletion({ clocks, deletedAt, source }: CopiedTask): boolean {
  if (deletedAt === null || clocks.deletedAt === undefined) return false
  const settled = source?.settled?.deletedAt
  if (settled?.clock === clocks.deletedAt) return settled.editedAt === undefined
  return timeOf(clocks.deletedAt) < timeOf(deletedAt)
}

/** Deleted by the one who deleted its task, at one stroke: a merge that makes it follow gives it a clock of its own. */
function wasDeletedWithTask({ clocks, deletedAt }: CopiedTask, parent: CopiedTask | null): boolean {
  const clock = clocks.deletedAt
  return clock === undefined || clock === parent?.clocks.deletedAt || timeOf(clock) === timeOf(deletedAt)
}

/**
 * Null for a subtask that only follows its parent. One born here that somebody deleted along with the task does not come
 * back with it: the source, which brings the task back, never had it.
 */
function deletionOf(task: CopiedTask, parent: CopiedTask | null): Deletion | null {
  const at = timeOf(task.deletedAt)
  if (at === NEVER) return null
  const isBornHere = task.source === null
  if (at === timeOf(parent?.deletedAt) && !(isBornHere && wasDeletedWithTask(task, parent))) return null
  return { at, missing: isNobodysDeletion(task) }
}

function isTouchedBelow(node: TaskNode, movedIn: MovedIn): boolean {
  return node.children.some(
    (child) =>
      deletionOf(child.task, node.task) === null && (isTouched(child.task, movedIn) || isTouchedBelow(child, movedIn)),
  )
}

function sideOf(node: TaskNode | null, parent: Side | null, movedIn: MovedIn): Side | null {
  if (node === null) return null
  return {
    node,
    task: node.task,
    parent: parent?.task ?? null,
    deletion: deletionOf(node.task, parent?.task ?? null),
    touched: isTouched(node.task, movedIn),
    touchedBelow: isTouchedBelow(node, movedIn),
    isLeft: false,
  }
}

function sidesOf({ shared, mine }: Sides): Side[] {
  return [shared, mine].filter((side) => side !== null)
}

/** Something that may have changed after the deletion: not a completion that is dated before. */
function showsAnotherContent(task: CopiedTask, deleted: CopiedTask): boolean {
  return COMMON_FIELDS.some(
    (field) =>
      field !== "position" &&
      !(field === "completedAt" && task.completedAt !== null) &&
      isAsRead(task, field) &&
      isAsRead(deleted, field) &&
      canonical(task[field]) !== canonical(deleted[field]),
  )
}

function changedAfter(side: Side, sides: readonly Side[], deletedAt: number): boolean {
  if (side.isLeft && side.deletion !== null) return false
  const changedAt = changedInSource(side.task)
  if (changedAt !== null) return changedAt > deletedAt
  if (!stampOf(side.task, "completedAt").edited && timeOf(side.task.completedAt) > deletedAt) return true
  if ((side.deletion !== null && !side.deletion.missing) || readOf(side.task) <= deletedAt) return false
  return latestChange(side) > deletedAt && showsMoreThan(side, sides, deletedAt)
}

function showsMoreThan({ task }: Side, sides: readonly Side[], deletedAt: number): boolean {
  return sides.some((other) => timeOf(other.task.deletedAt) === deletedAt && showsAnotherContent(task, other.task))
}

/** When a task last changed, at the latest. The source does not date the changes of a step, but they date its task. */
function latestChange({ task, parent }: Side): number {
  const isDated = parent !== null && readOf(parent) >= readOf(task)
  return changedInSource(task) ?? (isDated ? changedInSource(parent) : null) ?? readOf(task)
}

function restoredAfter(side: Side, deletedAt: number): boolean {
  const restored = stampOf(side.task, "deletedAt")
  return side.task.deletedAt === null && restored.edited && restored.at > deletedAt
}

function personalDeletion(sides: readonly Side[]): Deletion | null {
  const at = Math.max(NEVER, ...sides.map(({ deletion }) => (deletion && !deletion.missing ? deletion.at : NEVER)))
  if (at === NEVER || sides.some((side) => changedAfter(side, sides, at) || restoredAfter(side, at))) return null
  return { at, missing: false }
}

/**
 * An importer leaves alone the rows that did not change, with the date of an older reading: they are there because the
 * last reading still had them. Those that someone worked on or deleted here may have left the source, but nothing says
 * so. A row added by a merge is different: it comes from another copy, and the last reading may not have had it, unless
 * that merge kept it on purpose. So is a row that was deleted here and that the source changed after: a later reading
 * that had it would have brought it back.
 */
function lastSeen(side: Side | null, listReadAt: number, isOutdated: boolean): number {
  if (side === null) return NEVER
  if (isBack(side.task) || (isOutdated && side.deletion !== null)) return readOf(side.task)
  const isKept = side.task.deletedAt === null && side.task.clocks.deletedAt !== undefined
  const isDoubtful = (isAddedByMerge(side.task) && !isKept) || isNobodysDeletion(side.task)
  return isDoubtful ? readOf(side.task) : Math.max(readOf(side.task), listReadAt)
}

/** Deleted by somebody, then brought back by a merge because the source had changed it. */
function isBack(task: CopiedTask): boolean {
  return task.deletedAt === null && stampOf(task, "deletedAt").revived === true
}

/** Whether the source changed the task after somebody deleted it. */
function isDeletionOutdated(sides: readonly Side[]): boolean {
  return sides.some(
    ({ deletion }) =>
      deletion !== null && !deletion.missing && sides.some((side) => changedAfter(side, sides, deletion.at)),
  )
}

function deletionInSource({ shared, mine }: Sides, reads: Reads, strict: boolean): Deletion | null {
  const isOutdated = isDeletionOutdated(sidesOf({ shared, mine }))
  const seenAt = Math.max(lastSeen(shared, reads.shared, isOutdated), lastSeen(mine, reads.mine, isOutdated))
  const readAt = Math.max(reads.shared, reads.mine)
  const known = shared?.deletion?.missing ? shared.deletion : null
  const isExact = known !== null || isOutdated || (shared !== null && isBack(shared.task))
  if (seenAt >= readAt - (strict && !isExact ? SAME_READING : 0)) return null
  // Deleted with its parent: it goes on following it, whatever its own date says.
  if (strict && !shared?.deletion && shared?.task.deletedAt) return null
  return known ?? { at: readAt, missing: true }
}

function mergePair(context: Context, pair: TaskPair, parent: Sides, reads: Reads): Merged {
  const sides = {
    shared: sideOf(pair.shared, parent.shared, context.movedIn),
    mine: mySideOf(context, pair.mine, parent.mine),
  }
  const children = mergeSiblings(context, pair.shared?.children ?? [], pair.mine?.children ?? [], sides, {
    shared: pair.shared ? fullReadOf(pair.shared.task) : NEVER,
    mine: pair.mine ? fullReadOf(pair.mine.task) : NEVER,
  })
  const touched =
    sidesOf(sides).some((side) => side.touched) || children.some((child) => child.touched && child.deletion === null)
  const isKept = touched || (sides.shared !== null && context.spared.has(sides.shared.task.id))
  const deletion = personalDeletion(sidesOf(sides)) ?? (isKept ? null : deletionInSource(sides, reads, context.strict))
  const isStale = sides.mine !== null && readOf(sides.mine.task) < lastSeen(sides.mine, reads.mine, false)
  return { ...sides, children, touched, deletion, isStale }
}

function mergeSiblings(
  context: Context,
  shared: readonly TaskNode[],
  mine: readonly TaskNode[],
  parent: Sides,
  reads: Reads,
): Merged[] {
  const { pairs, ambiguous } = pairTasks(
    shared,
    mine,
    reads,
    (task) => derivedId(`${context.project.id}/${task.id}`),
    context.confirmed,
  )
  for (const { sharedId, mineId } of ambiguous) if (context.movedOut.has(mineId)) context.spared.add(sharedId)
  context.plan.ambiguous.push(...ambiguous)
  return pairs.map((pair) => mergePair(context, pair, parent, reads))
}

/** What I wrote on a task that I moved elsewhere stays with me. What I had done to one that I deleted is undone. */
function mySideOf({ movedOut, movedIn }: Context, node: TaskNode | null, parent: Side | null): Side | null {
  const side = sideOf(node, parent, movedIn)
  if (side === null) return null
  const task = withoutEdits(side.task)
  if (movedOut.has(task.id)) return { ...side, task, touched: true }
  if (task.deletedAt === null || isNobodysDeletion(task)) return side
  // Nobody can bring back a task born here: it was only mine.
  const deletion = side.deletion ?? (task.source ? null : { at: timeOf(task.deletedAt), missing: false })
  return { ...side, task, deletion, touched: false, touchedBelow: false, isLeft: true }
}

type Placement = { parentId: string | null; deletion: Deletion | null; keyOf: (task: CopiedTask) => string }

type Draft<Values> = { values: Partial<Values>; clocks: FieldClocks; stamps: Map<string, Stamp> }

/** Whether my copy of a row is a later reading of the source than the shared one. */
function compareReadings(mine: Pick<CopiedTask, "source">, shared: Pick<CopiedTask, "source">): number {
  const [changed, known] = [changedInSource(mine), changedInSource(shared)]
  return (changed !== null && known !== null && changed - known) || readOf(mine) - readOf(shared)
}

function orderOf(mine: Stamp, shared: Stamp, readings: number): number {
  return mine.edited || shared.edited || isWithheld(mine) || isWithheld(shared) ? compareStamps(mine, shared) : readings
}

function sameValue(field: string, a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (field === "completedAt") return timeOf(a as string | null) === timeOf(b as string | null)
  return canonical(a) === canonical(b)
}

type Row = Pick<CopiedTask, "createdAt" | "source"> & { clocks?: FieldClocks }

// Between two readings, a value may have changed and come back: a relative who saw it meanwhile must not win.
function mayHaveChanged(field: string, mine: Row, shared: Row): boolean {
  // The source does not date a change of order.
  if (field === "position") return true
  const [changed, known] = [changedInSource(mine), changedInSource(shared)]
  if (changed !== null && known !== null) return changed !== known
  return field === "completedAt" || field === "title"
}

function settleField<R extends Row>(
  draft: Draft<R>,
  field: string & keyof R,
  shared: R,
  mine: R,
  readings = compareReadings(mine, shared),
): void {
  const [known, stamp] = [stampOf(shared, field), stampOf(mine, field)]
  const same = sameValue(field, mine[field], shared[field])
  const order = orderOf(stamp, known, readings)
  const wins = order > 0 || (order === 0 && !same && canonical(mine[field]) > canonical(shared[field]))
  draft.stamps.set(field, wins ? stamp : known)
  if (!wins || (same && !stamp.edited && !mayHaveChanged(field, mine, shared))) return
  if (!same) draft.values[field] = mine[field]
  draft.clocks[field] = isoOf(clockFor(stamp, shared, field))
}

/** An edit made just after an import would pass for a reading, once the row is merged. */
function promoteEdits(draft: Draft<Row>, shared: Row): void {
  if (shared.source === null || shared.source.mergedSince) return
  for (const [field, stamp] of draft.stamps) {
    const isLow = currentClock(shared, field) < floorOf(shared) + READING_WINDOW
    if (stamp.edited && isLow && draft.clocks[field] === undefined) {
      draft.clocks[field] = isoOf(clockFor(stamp, shared, field))
    }
  }
}

/** The source of a row, completed with what its clocks alone would get wrong. */
function withSettled(source: ImportSource, row: Omit<Row, "source">, stamps: Map<string, Stamp>): ImportSource {
  const plain = { ...row, source: { ...source, settled: undefined } }
  const settled: Record<string, SettledValue> = {}
  for (const [field, stamp] of stamps) {
    const clock = row.clocks?.[field] ?? row.clocks?.["*"]
    const { edited, at } = stampOf(plain, field)
    if (clock !== undefined && isWithheld(stamp)) settled[field] = { clock, withheld: true }
    const isPlain = edited === stamp.edited && (!edited || at === stamp.at) && !stamp.revived
    if (clock === undefined || isWithheld(stamp) || isPlain) continue
    const revived = stamp.revived ? { revived: true } : {}
    settled[field] = { clock, ...(stamp.edited ? { editedAt: isoOf(stamp.at) } : {}), ...revived }
  }
  const isPlain = Object.keys(settled).length === 0
  return withoutUndefined({ ...source, settled: isPlain ? undefined : settled })
}

function withoutUndefined(source: ImportSource): ImportSource {
  return Object.fromEntries(Object.entries(source).filter(([, value]) => value !== undefined)) as ImportSource
}

function joinedFullRead(rows: readonly Row[], importedAt: number): string | null | undefined {
  const readAt = Math.max(...rows.map(fullReadOf))
  if (readAt === importedAt) return undefined
  return readAt === NEVER ? null : isoOf(readAt)
}

// They go with the id: an importer finds the steps of a task and the tasks of a list by them.
const IDENTITY_KEYS = ["account", "list", "task"]

function joinedExtra(
  shared: ImportSource["extra"],
  latest: ImportSource["extra"],
  isMovedIn: boolean,
): ImportSource["extra"] {
  const isIdentity = ([key]: [string, string]) => IDENTITY_KEYS.includes(key)
  const others = Object.entries(latest ?? {}).filter((entry) => !isIdentity(entry))
  const movedIn: [string, string][] = isMovedIn ? [["list", OTHER_LIST]] : []
  const extra = Object.fromEntries([...others, ...Object.entries(shared ?? {}).filter(isIdentity), ...movedIn])
  return latest === undefined && Object.keys(extra).length === 0 ? undefined : extra
}

function joinedSource(shared: Row, mine: Row | null, draft: Draft<Row>): ImportSource | null {
  if (shared.source === null) return null
  const rows = mine?.source ? [shared, mine] : [shared]
  const latest = mine?.source && compareReadings(mine, shared) > 0 ? mine.source : shared.source
  const importedAt = Math.max(...rows.map(readOf))
  const changedAt = Math.max(...rows.map((row) => changedInSource(row) ?? NEVER))
  const source: ImportSource = {
    ...shared.source,
    createdAt: shared.source.createdAt ?? mine?.source?.createdAt,
    extra: joinedExtra(shared.source.extra, latest.extra, rows.some(isMarkedAsMoved)),
    importedAt: isoOf(importedAt),
    updatedAt: changedAt === NEVER ? undefined : isoOf(changedAt),
    fullReadAt: joinedFullRead(rows, importedAt),
    mergedSince: shared.source.mergedSince ?? shared.source.importedAt,
  }
  return withSettled(
    source,
    { createdAt: shared.createdAt, clocks: { ...shared.clocks, ...draft.clocks } },
    draft.stamps,
  )
}

function settleSource(draft: Draft<Row>, shared: Row, mine: Row | null, stored: ImportSource | null): void {
  // Nothing to say about a row that this merge leaves alone.
  if (mine === null && Object.keys(draft.clocks).length === 0) return
  promoteEdits(draft, shared)
  const source = joinedSource(shared, mine, draft)
  if (canonical(source) === canonical(stored)) return
  draft.values.source = source
  const stamp = { edited: false, at: Math.max(readOf(shared), mine ? readOf(mine) : NEVER) }
  draft.clocks.source = isoOf(clockFor(stamp, shared, "source"))
}

function deletionClock(deletion: Deletion, row: Row): number {
  const base = currentClock(row, "deletedAt")
  if (deletion.missing) return base + DELETED_IN_SOURCE_DELAY
  return Math.max(clockFor({ edited: true, at: deletion.at }, row, "deletedAt"), base + DELETED_BY_SOMEBODY_DELAY)
}

/** The last change of a task that was deleted before. A completion has its own date, if nothing else is new. */
function lastChange(sides: readonly Side[], deletedAt: number): number {
  const changes = sides.map((side) => {
    const isDone = changedInSource(side.task) === null && timeOf(side.task.completedAt) > deletedAt
    return isDone && !showsMoreThan(side, sides, deletedAt) ? timeOf(side.task.completedAt) : latestChange(side)
  })
  return Math.max(...changes)
}

function restoringStamp(sides: readonly Side[]): Stamp {
  const stamps = sides.filter(({ task }) => task.deletedAt === null).map(({ task }) => stampOf(task, "deletedAt"))
  return stamps.reduce((best, stamp) => (compareStamps(stamp, best) > 0 ? stamp : best), { edited: false, at: NEVER })
}

/** A subtask that comes back because its task does, without having changed itself: nobody's own deletion is undone. */
function onlyFollows(merged: Merged, shared: Side, deletedAt: number): boolean {
  const sides = sidesOf(merged)
  if (shared.deletion !== null || restoringStamp(sides).edited) return false
  return !sides.some((side) => changedAfter(side, sides, deletedAt))
}

function settleDeletion(draft: Draft<TaskValues>, merged: Merged, shared: Side, deletion: Deletion | null): void {
  const base = currentClock(shared.task, "deletedAt")
  const known = timeOf(shared.task.deletedAt)
  if (deletion !== null) {
    const isKnown = known === deletion.at
    draft.stamps.set(
      "deletedAt",
      isKnown ? stampOf(shared.task, "deletedAt") : { edited: !deletion.missing, at: deletion.at },
    )
    if (isKnown) return
    draft.values.deletedAt = isoOf(deletion.at)
    draft.clocks.deletedAt = isoOf(deletionClock(deletion, shared.task))
    return
  }
  const restoring = restoringStamp(sidesOf(merged))
  draft.stamps.set("deletedAt", restoring)
  if (known !== NEVER && onlyFollows(merged, shared, known)) {
    draft.values.deletedAt = null
    draft.stamps.set("deletedAt", { edited: false, at: readOf(shared.task), revived: true })
    draft.clocks.deletedAt = isoOf(base + KEPT_DELAY)
  } else if (known !== NEVER) {
    draft.values.deletedAt = null
    const change: Stamp = {
      edited: true,
      revived: true,
      at: Math.max(known + 1, lastChange(sidesOf(merged), known), restoring.edited ? restoring.at : NEVER),
    }
    const isNobodys = isNobodysDeletion(shared.task)
    if (!isNobodys) draft.stamps.set("deletedAt", change)
    draft.clocks.deletedAt = isoOf(isNobodys ? base + KEPT_DELAY : clockFor(change, shared.task, "deletedAt"))
  } else if (restoring.edited && compareStamps(restoring, stampOf(shared.task, "deletedAt")) > 0) {
    draft.clocks.deletedAt = isoOf(clockFor(restoring, shared.task, "deletedAt"))
  } else if (merged.touched && !shared.touched && !shared.touchedBelow) {
    draft.clocks.deletedAt = isoOf(base + KEPT_DELAY)
  }
}

function settleTimeZone(draft: Draft<TaskValues>, shared: CopiedTask, mine: CopiedTask): void {
  if (draft.clocks.dueTime === undefined) return
  if (shared.dueTimeZone !== mine.dueTimeZone) draft.values.dueTimeZone = mine.dueTimeZone
  draft.clocks.dueTimeZone = isoOf(clockFor(stampOf(mine, "dueTime"), shared, "dueTimeZone"))
}

/** What I wrote on a task before deleting it is not sent with the deletion. Null when nothing else is left. */
function writtenOf(task: CopiedTask, deletion: Deletion | null): CopiedTask | null {
  if (deletion === null || task.deletedAt === null) return task
  return task.source === null ? null : withoutEdits(task)
}

function patchRow({ plan, stored }: Context, merged: Merged, shared: Side, deletion: Deletion | null): void {
  const mine = merged.mine && writtenOf(merged.mine.task, deletion)
  const draft: Draft<TaskValues & Row> = { values: {}, clocks: {}, stamps: new Map() }
  const readings = mine ? compareReadings(mine, shared.task) : 0
  for (const field of COMMON_FIELDS) {
    if (mine) settleField<CopiedTask>(draft as Draft<CopiedTask>, field, shared.task, mine, readings)
    else draft.stamps.set(field, stampOf(shared.task, field))
  }
  if (mine) settleTimeZone(draft, shared.task, mine)
  settleDeletion(draft, merged, shared, deletion)
  settleSource(draft, shared.task, mine, stored.get(shared.task.id) ?? null)
  const { values, clocks } = draft
  if (Object.keys(clocks).length === 0) return
  const target = values.deletedAt && shared.task.deletedAt === null ? plan.delete : plan.patch
  target.push({ id: shared.task.id, values, clocks })
}

function freeId(context: Context, key: string): string {
  let id = derivedId(`${context.project.id}/${key}`)
  for (let attempt = 2; context.usedIds.has(id); attempt += 1) id = derivedId(`${context.project.id}/${key}#${attempt}`)
  context.usedIds.add(id)
  return id
}

/** My row as if it had just entered the shared list: the same start for every relative who has the task. */
function startOfNewRow(task: CopiedTask): Row {
  const createdAt = Math.min(parseTime(task.createdAt), createdInSource(task) ?? Number.POSITIVE_INFINITY)
  const start = isoOf(createdAt)
  return {
    createdAt: start,
    source: task.source && { ...task.source, mergedSince: start, settled: undefined },
    clocks: {},
  }
}

function clocksOfNewRow(task: CopiedTask, start: Row, stamps: Map<string, Stamp>): FieldClocks {
  if (task.source === null) {
    return Object.fromEntries(Object.entries(task.clocks).filter(([field]) => !PERSONAL.has(field)))
  }
  const clocks: FieldClocks = {}
  for (const [field, stamp] of stamps) clocks[field] = isoOf(clockFor(stamp, start, field))
  if (clocks.dueTime) clocks.dueTimeZone = clocks.dueTime
  clocks.source = isoOf(clockFor({ edited: false, at: readOf(task) }, start, "source"))
  return clocks
}

function createRow(context: Context, merged: Merged, mine: CopiedTask, placement: Placement): string {
  const { deletion, parentId } = placement
  const task = writtenOf(mine, deletion) ?? { ...mine, ...EMPTY_CONTENT }
  const stamps = new Map<string, Stamp>(COMMON_FIELDS.map((field) => [field, stampOf(task, field)]))
  const start = startOfNewRow(task)
  const clocks = clocksOfNewRow(task, start, stamps)
  if (deletion) {
    clocks.deletedAt = isoOf(deletionClock(deletion, start))
    // A subtask born here goes with its parent, and nobody's deletion has to be able to come back with it.
    if (!task.source) clocks.deletedAt = isoOf(0)
    stamps.set("deletedAt", { edited: !deletion.missing, at: deletion.at })
  } else if (task.source) {
    const restoring = restoringStamp(sidesOf(merged))
    stamps.set("deletedAt", restoring)
    if (restoring.edited) clocks.deletedAt = isoOf(clockFor(restoring, start, "deletedAt"))
    else if (merged.touched || merged.isStale) clocks.deletedAt = isoOf(parseTime(start.createdAt) + KEPT_DELAY)
  }
  const row: CopiedTask = {
    id: freeId(context, placement.keyOf(task)),
    title: task.title,
    description: task.description,
    due: task.due,
    dueTime: task.dueTime,
    dueTimeZone: task.dueTimeZone,
    reminderAt: null,
    recurrence: task.recurrence,
    place: null,
    priority: task.priority,
    projectId: parentId === null ? context.project.id : null,
    sectionId: task.sectionId,
    parentId,
    position: task.position,
    completedAt: task.completedAt,
    focusDate: null,
    labels: task.labels,
    links: task.links,
    assigneeId: task.assigneeId,
    spaceId: context.project.spaceId,
    source: start.source && withSettled(start.source, { createdAt: start.createdAt, clocks }, stamps),
    createdAt: start.createdAt,
    updatedAt: isoOf(Math.max(parseTime(start.createdAt), ...Object.values(clocks).map((clock) => parseTime(clock)))),
    deletedAt: deletion && isoOf(deletion.at),
    clocks,
  }
  const rows = deletion ? context.plan.createDeleted : context.plan.create
  rows.push(row)
  return row.id
}

/** What tells a task from its siblings in the same way for every relative, whose Graph ids may differ. */
function siblingKeys(siblings: readonly Merged[], parentId: string | null): (task: CopiedTask) => string {
  const counts = new Map<number, number>()
  for (const { mine, shared } of siblings) {
    const createdAt = createdInSource((mine ?? shared)?.task ?? { source: null })
    if (createdAt !== null) counts.set(createdAt, (counts.get(createdAt) ?? 0) + 1)
  }
  return (task) => {
    if (task.source === null) return task.id
    const createdAt = createdInSource(task)
    if (createdAt === null) return `${parentId}/${task.source.id}`
    if (counts.get(createdAt) === 1) return `${parentId}/${createdAt}`
    const completedAt = stampOf(task, "completedAt").edited ? NEVER : timeOf(task.completedAt)
    const occurrence = task.recurrence ? "repeats" : completedAt
    return `${parentId}/${createdAt}/${normalizedText(task.title)}/${occurrence}`
  }
}

function write(context: Context, siblings: readonly Merged[], parentId: string | null, above: Deletion | null): void {
  const keyOf = siblingKeys(siblings, parentId)
  for (const merged of siblings) {
    // Nobody deleted a subtask that only follows its parent: it has to be able to come back with it.
    const deletion = merged.deletion ?? (above && { at: above.at, missing: true })
    const { shared, mine } = merged
    if (!shared && !mine?.task.source && merged.deletion) continue
    const isElsewhere = mine !== null && context.movedOut.has(mine.task.id)
    if (!shared && isElsewhere) continue
    if (shared) patchRow(context, merged, shared, deletion)
    const id = shared ? shared.task.id : mine && createRow(context, merged, mine.task, { parentId, deletion, keyOf })
    if (mine && id && !deletion && !isElsewhere) context.plan.ids.set(mine.task.id, id)
    write(context, merged.children, id, deletion)
  }
}

/** A list made here that holds imported tasks proves nothing about those it does not hold. */
function listReadAt({ project }: ListCopy): number {
  return fullReadOf(project)
}

function mergeProject({ project: shared }: ListCopy, { project: mine }: ListCopy): MergePlan["project"] {
  const draft: Draft<ListCopy["project"]> = { values: {}, clocks: {}, stamps: new Map() }
  settleField(draft, "name", shared, mine)
  if (stampOf(mine, "color").edited && mine.source) settleField(draft, "color", shared, mine)
  else draft.stamps.set("color", stampOf(shared, "color"))
  settleSource(draft as Draft<Row>, shared, mine, shared.source)
  const { values, clocks } = draft
  return Object.keys(clocks).length > 0 ? { id: shared.id, values, clocks } : null
}

/** My sections under the shared ones of the same name; the others are added. */
function mergeSections(context: Context, shared: readonly CopiedSection[], mine: readonly CopiedSection[]) {
  const known = new Map(shared.map((section) => [section.id, section]))
  const byName = new Map(
    shared.filter((row) => row.deletedAt === null).map((row) => [normalizedText(row.name), row.id]),
  )
  const ids = new Map<string, string | null>()
  for (const section of mine.filter(({ deletedAt }) => deletedAt === null)) {
    const name = normalizedText(section.name)
    const id = derivedId(`${context.project.id}/section/${name}`)
    const existing = known.has(section.id) ? section.id : byName.get(name)
    ids.set(section.id, existing ?? (known.has(id) ? null : id))
    if (existing || known.has(id)) continue
    byName.set(name, id)
    context.plan.sections.push({ ...section, id, projectId: context.project.id, spaceId: context.project.spaceId })
  }
  return ids
}

function withSharedSection(task: CopiedTask, ids: ReadonlyMap<string, string | null>): CopiedTask {
  if (task.sectionId === null) return task
  const sectionId = ids.get(task.sectionId) ?? null
  if (sectionId !== null) return { ...task, sectionId }
  const { sectionId: _, ...clocks } = task.clocks
  return { ...task, sectionId, clocks }
}

/** The others only learn that a task was moved into the list, not from which one. */
function withoutOtherList({ movedIn }: Context, task: CopiedTask): CopiedTask {
  return movedIn.has(task.id) && task.parentId === null ? { ...task, source: fromOtherList(task.source) } : task
}

function listKeyOf({ source }: Pick<CopiedTask, "source">): string | undefined {
  return source?.extra?.list
}

function isMarkedAsMoved(row: Pick<CopiedTask, "source">): boolean {
  return listKeyOf(row) === OTHER_LIST
}

function movedIntoList({ project, tasks }: ListCopy): string[] {
  const home = listKeyOf(project)
  const isFromElsewhere = (task: CopiedTask) => {
    const key = listKeyOf(task)
    if (key === undefined || task.parentId !== null) return false
    // A list made here: whatever was imported comes from another one.
    return home === undefined ? project.source === null : key !== home
  }
  const isMovedIn = (task: CopiedTask) =>
    isMarkedAsMoved(task) || (isAddedByMerge(task) ? task.clocks.projectId !== undefined : isFromElsewhere(task))
  return tasks.filter(isMovedIn).map((task) => task.id)
}

/** Rows that nobody worked on, read as late as their list. */
function readWithList(nodes: readonly TaskNode[], listReadAt: number, context: Context): TaskNode[] {
  const { movedIn, movedOut } = context
  return nodes.map((node) => {
    const { task } = node
    const { source } = task
    const isUnchanged = task.deletedAt === null && !isTouched(task, movedIn) && !isTouchedBelow(node, movedIn)
    const isLate =
      isUnchanged && !movedOut.has(task.id) && readOf(task) < listReadAt && !isAddedByMerge(task) && !isBack(task)
    const current =
      isLate && source
        ? {
            ...task,
            source: {
              ...source,
              importedAt: isoOf(listReadAt),
              mergedSince: source.mergedSince ?? source.importedAt,
            },
          }
        : task
    return { task: current, children: readWithList(node.children, fullReadOf(current), context) }
  })
}

type ContextOptions = MergeChoices & { strict: boolean; mine?: ListCopy }

function newContext(shared: ListCopy, { strict, mine, same = [], movedOut = new Set() }: ContextOptions): Context {
  const { project, tasks } = shared
  const plan: MergePlan = {
    project: null,
    sections: [],
    create: [],
    createDeleted: [],
    patch: [],
    delete: [],
    ids: new Map(),
    ambiguous: [],
  }
  const confirmed = new Map(same.map(({ mineId, sharedId }) => [mineId, sharedId]))
  const movedIn = new Set([...movedIntoList(shared), ...(mine ? movedIntoList(mine) : [])])
  const stored = new Map(tasks.map((task) => [task.id, task.source]))
  return {
    project,
    plan,
    usedIds: new Set(stored.keys()),
    confirmed,
    strict,
    movedIn,
    movedOut,
    spared: new Set(),
    stored,
  }
}

function finished({ plan }: Context, shared: ListCopy): MergePlan {
  const alive = new Set(shared.tasks.filter((task) => task.deletedAt === null).map((task) => task.id))
  for (const { id, values } of [...plan.patch, ...plan.delete]) {
    if (values.deletedAt === null) alive.add(id)
    else if (values.deletedAt) alive.delete(id)
  }
  const ambiguous = plan.ambiguous.filter(({ sharedId, mineId }) => alive.has(sharedId) && plan.ids.has(mineId))
  return { ...plan, ambiguous }
}

const NO_PARENT = { shared: null, mine: null }

export type MergeChoices = {
  /** Ambiguous pairs that the person recognised as one task. */
  same?: readonly AmbiguousTasks[]
  /**
   * Tasks and steps of mine that came with this list and that I moved elsewhere since. They only prove that the shared
   * ones still exist: none is created, and nothing that I wrote on them is used.
   */
  movedOut?: ReadonlySet<string>
}

/** What to write in the shared list so that it also holds my copy. Pure: the same copies give the same plan. */
export function mergeListCopies(shared: ListCopy, mine: ListCopy, choices: MergeChoices = {}): MergePlan {
  const context = newContext(shared, { ...choices, strict: false, mine })
  context.plan.project = mergeProject(shared, mine)
  const sectionIds = mergeSections(context, shared.sections ?? [], mine.sections ?? [])
  const myTasks = mine.tasks.map((task) => withSharedSection(withoutOtherList(context, task), sectionIds))
  const reads = { shared: listReadAt(shared), mine: listReadAt(mine) }
  const nodes = readWithList(taskTree(shared.tasks), reads.shared, context)
  const myNodes = readWithList(taskTree(myTasks), reads.mine, context)
  write(context, mergeSiblings(context, nodes, myNodes, NO_PARENT, reads), null, null)
  return finished(context, shared)
}

/**
 * To run on a shared list after receiving changes: relatives who merged at the same moment without seeing each other
 * can leave a task that a later copy no longer had, or delete one that someone was working on.
 */
export function repairMergedList(shared: ListCopy): MergePlan {
  const context = newContext(shared, { strict: true })
  const reads = { shared: listReadAt(shared), mine: NEVER }
  const nodes = readWithList(taskTree(shared.tasks), reads.shared, context)
  write(context, mergeSiblings(context, nodes, [], NO_PARENT, reads), null, null)
  return finished(context, shared)
}

function patched<Row extends { id: string; updatedAt: string; clocks?: FieldClocks }>(
  row: Row,
  patch: RowPatch<object> | undefined | null,
): Row {
  if (!patch) return row
  const clocks = { ...row.clocks, ...patch.clocks }
  const latest = Math.max(parseTime(row.updatedAt), ...Object.values(patch.clocks).map((clock) => parseTime(clock)))
  return { ...row, ...patch.values, clocks, updatedAt: isoOf(latest) }
}

/** The shared list once the plan is carried out. */
export function applyMergePlan(shared: ListCopy, plan: MergePlan): ListCopy {
  const patches = new Map([...plan.patch, ...plan.delete].map((patch) => [patch.id, patch]))
  return {
    project: patched(shared.project, plan.project),
    tasks: [...shared.tasks.map((task) => patched(task, patches.get(task.id))), ...plan.create, ...plan.createDeleted],
    sections: [...(shared.sections ?? []), ...plan.sections],
  }
}
