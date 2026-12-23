import {
  type CopiedTask,
  type FieldClocks,
  type ImportSource,
  type ListCopy,
  type MergeChoices,
  type MergePlan,
  mergeListCopies,
  type RowPatch,
  type SettledValue,
  type Stamp,
  stampOf,
} from "@tickleaf/core"
import {
  attachments,
  type Db,
  type ProjectRow,
  projects,
  sections,
  type TaskRow,
  taskOverlays,
  tasks,
} from "@tickleaf/db"
import { and, eq, inArray, isNull } from "@tickleaf/db/orm"
import { noteCopy } from "@/lib/files/provenance"
import { labels } from "@/lib/labels"
import { newId, nowIso, observeUpdate, touched } from "@/lib/services/clock"
import { hasPersonalValue, PERSONAL_FIELDS, type PersonalFields, saveOverlay } from "@/lib/services/personal-fields"
import { rowsFromList } from "../import/source-origin"
import { type CopyToMerge, readCopyToMerge, readListCopy } from "./list-copies"

type Values = Record<string, unknown>
/** `stamps`: where each replaced value came from, an imported one or somebody's edit. */
type Written = { id: string; before: Values; after: Values; stamps: Record<string, Stamp> }
type Row = { id: string; clocks: FieldClocks; createdAt: string; source: ImportSource | null }

/** What a merge wrote, to take it back. Later changes by other members are kept. */
export type MergeUndo = {
  spaceId: string
  mineId: string
  created: { sections: string[]; tasks: string[]; attachments: string[] }
  patchedProjects: Written[]
  patchedTasks: Written[]
  personal: { id: string; before: PersonalFields; after: Partial<PersonalFields> }[]
  removed: { sections: string[]; tasks: string[]; attachments: string[]; subprojects: string[] }
}

export type MergeResult = {
  sharedId: string
  /** Tasks added to the shared list. */
  added: number
  undo: MergeUndo
}

/** One of my lists, the shared list to bring it into, and the tasks that I said are the same. */
export type MergeRequest = { mineId: string; sharedId: string; same?: MergeChoices["same"] }

/** Two tasks that may be one, to ask about before merging. */
export type DoubtfulTasks = { sharedId: string; mineId: string; sharedTitle: string; mineTitle: string }

const ROWS_PER_STATEMENT = 400

function chunksOf<Item>(items: readonly Item[]): Item[][] {
  const chunks: Item[][] = []
  for (let start = 0; start < items.length; start += ROWS_PER_STATEMENT) {
    chunks.push(items.slice(start, start + ROWS_PER_STATEMENT))
  }
  return chunks
}

async function requireList(db: Db, id: string): Promise<ProjectRow> {
  const [project] = await db
    .select()
    .from(projects)
    .where(and(eq(projects.id, id), isNull(projects.deletedAt)))
  if (!project) throw new Error(labels.errors.projectNotFound(id))
  return project
}

function pick(row: object, fields: readonly string[]): Values {
  const known: Values = { ...row }
  return Object.fromEntries(fields.map((field) => [field, known[field]]))
}

function sameValue(left: unknown, right: unknown): boolean {
  return JSON.stringify(left ?? null) === JSON.stringify(right ?? null)
}

function observeClocks(rows: readonly { clocks: FieldClocks }[]): void {
  for (const { clocks } of rows) for (const clock of Object.values(clocks)) observeUpdate(clock)
}

type PatchedTable = typeof projects | typeof tasks

async function applyPatch(
  db: Db,
  table: PatchedTable,
  row: Row | undefined,
  { id, values, clocks }: RowPatch<object>,
): Promise<Written[]> {
  if (!row) return []
  await db
    .update(table)
    .set({ ...values, clocks: { ...row.clocks, ...clocks }, ...touched() })
    .where(eq(table.id, id))
  const fields = Object.keys(values)
  const stamps = Object.fromEntries(fields.map((field) => [field, stampOf(row, field)]))
  return [{ id, before: pick(row, fields), after: { ...values }, stamps }]
}

function originOf({ source }: Pick<CopiedTask, "source">): string {
  return JSON.stringify([source?.extra?.task ?? null, source?.id ?? null])
}

/**
 * The rows of the plan to add. A deleted task goes along only if the others had it at Microsoft: one that I had moved
 * into my list, then deleted, is not theirs to read.
 */
function rowsToAdd(plan: MergePlan, mine: ListCopy): MergePlan["create"] {
  const known = new Set(rowsFromList(mine.project, mine.tasks).map(originOf))
  return [...plan.create, ...plan.createDeleted.filter((row) => known.has(originOf(row)))]
}

async function insertAdded(db: Db, plan: MergePlan, added: MergePlan["create"]): Promise<void> {
  const sectionRows = plan.sections.map((section) => ({ ...section, syncVersion: null }))
  for (const chunk of chunksOf(sectionRows)) await db.insert(sections).values(chunk).onConflictDoNothing()
  const taskRows = added.map((task) => ({
    ...task,
    reminderAt: null,
    focusDate: null,
    place: null,
    syncVersion: null,
  }))
  for (const chunk of chunksOf(taskRows)) await db.insert(tasks).values(chunk).onConflictDoNothing()
}

async function rowsById(db: Db, ids: readonly string[]): Promise<Map<string, TaskRow>> {
  const rows: TaskRow[] = []
  for (const chunk of chunksOf(ids)) rows.push(...(await db.select().from(tasks).where(inArray(tasks.id, chunk))))
  return new Map(rows.map((row) => [row.id, row]))
}

type Pair = { mine: CopiedTask; shared: TaskRow }

/** My reminder, my place and my focus follow the task, unless I already chose others on the shared one. */
async function carryPersonalFields(db: Db, pairs: readonly Pair[]): Promise<MergeUndo["personal"]> {
  const carried: MergeUndo["personal"] = []
  for (const { mine, shared } of pairs) {
    if (!hasPersonalValue(mine) || shared.deletedAt !== null) continue
    const fields = PERSONAL_FIELDS.filter((field) => mine[field] !== null && shared[field] === null)
    if (fields.length === 0) continue
    const after: Partial<PersonalFields> = pick(mine, fields)
    const before = { reminderAt: shared.reminderAt, focusDate: shared.focusDate, place: shared.place }
    await db.update(tasks).set(after).where(eq(tasks.id, shared.id))
    await saveOverlay(db, shared.id, after)
    carried.push({ id: shared.id, before, after })
  }
  return carried
}

async function attachmentsOf(db: Db, taskIds: readonly string[]) {
  const rows = []
  for (const chunk of chunksOf(taskIds)) {
    const alive = and(inArray(attachments.taskId, chunk), isNull(attachments.deletedAt))
    rows.push(...(await db.select().from(attachments).where(alive)))
  }
  return rows
}

/** The content of a file is kept by its fingerprint, so a file is copied by adding a row that names it. */
async function carryAttachments(db: Db, pairs: readonly Pair[], spaceId: string): Promise<string[]> {
  const sharedIds = new Map(pairs.map(({ mine, shared }) => [mine.id, shared.id]))
  const present = new Set(
    (await attachmentsOf(db, [...sharedIds.values()])).map(({ taskId, sha256 }) => `${taskId}/${sha256}`),
  )
  const mine = await attachmentsOf(db, [...sharedIds.keys()])
  const copied = mine.flatMap((row) => {
    const taskId = sharedIds.get(row.taskId)
    if (taskId === undefined || present.has(`${taskId}/${row.sha256}`)) return []
    return [{ row, copy: { ...row, id: newId(), taskId, spaceId, movedTo: null, clocks: {}, ...touched() } }]
  })
  const copies = copied.map(({ copy }) => copy)
  for (const chunk of chunksOf(copies)) await db.insert(attachments).values(chunk)
  for (const { row, copy } of copied) await noteCopy(db, row, copy)
  return copies.map(({ id }) => id)
}

type Tombstoned = typeof projects | typeof sections | typeof tasks | typeof attachments

async function setDeleted(db: Db, table: Tombstoned, ids: readonly string[], deletedAt: string | null): Promise<void> {
  for (const chunk of chunksOf(ids)) {
    await db
      .update(table)
      .set({ deletedAt, ...touched() })
      .where(inArray(table.id, chunk))
  }
}

function aliveIds(rows: readonly { id: string; deletedAt: string | null }[]): string[] {
  return rows.filter(({ deletedAt }) => deletedAt === null).map(({ id }) => id)
}

async function setParent(db: Db, ids: readonly string[], parentId: string | null): Promise<void> {
  for (const id of ids) {
    await db
      .update(projects)
      .set({ parentId, ...touched() })
      .where(eq(projects.id, id))
  }
}

async function removeMyCopy(
  db: Db,
  mineId: string,
  rows: { sections: readonly { id: string; deletedAt: string | null }[]; tasks: readonly CopiedTask[] },
): Promise<MergeUndo["removed"]> {
  const taskIds = aliveIds(rows.tasks)
  const subprojects = await db
    .select({ id: projects.id })
    .from(projects)
    .where(and(eq(projects.parentId, mineId), isNull(projects.deletedAt)))
  const removed = {
    sections: aliveIds(rows.sections),
    tasks: taskIds,
    attachments: (await attachmentsOf(db, taskIds)).map(({ id }) => id),
    subprojects: subprojects.map(({ id }) => id),
  }
  const now = nowIso()
  await setDeleted(db, attachments, removed.attachments, now)
  await setDeleted(db, tasks, removed.tasks, now)
  await setDeleted(db, sections, removed.sections, now)
  await setParent(db, removed.subprojects, null)
  await setDeleted(db, projects, [mineId], now)
  return removed
}

type Prepared = {
  spaceId: string
  sharedRow: ProjectRow
  mine: ListCopy
  shared: ListCopy
  movedOut: CopyToMerge["movedOut"]
  plan: MergePlan
}

async function prepareMerge(db: Db, mineId: string, sharedId: string, choices: MergeChoices): Promise<Prepared> {
  const [mineRow, sharedRow] = [await requireList(db, mineId), await requireList(db, sharedId)]
  const { spaceId } = sharedRow
  if (mineRow.spaceId !== null || spaceId === null) throw new Error(labels.sharing.errors.spaceNotFound)
  const [mine, shared] = [await readListCopy(db, mineRow), await readListCopy(db, sharedRow)]
  const { copy, movedOut } = await readCopyToMerge(db, mine, sharedRow)
  const plan = mergeListCopies(shared, copy, { ...choices, movedOut })
  return { spaceId, sharedRow, mine, shared, movedOut, plan }
}

export async function doubtfulTasks(db: Db, mineId: string, sharedId: string): Promise<DoubtfulTasks[]> {
  const { plan, mine, shared, movedOut } = await prepareMerge(db, mineId, sharedId, {})
  const titles = new Map([...mine.tasks, ...shared.tasks].map(({ id, title }) => [id, title]))
  return plan.ambiguous
    .filter((pair) => !movedOut.has(pair.mineId))
    .map((pair) => ({
      ...pair,
      sharedTitle: titles.get(pair.sharedId) ?? "",
      mineTitle: titles.get(pair.mineId) ?? "",
    }))
}

/** My tasks next to what they became in the shared list. */
async function mergedPairs(db: Db, { plan, mine, spaceId }: Prepared): Promise<Pair[]> {
  const mineById = new Map(mine.tasks.map((task) => [task.id, task]))
  const written = await rowsById(db, [...plan.ids.values()])
  return [...plan.ids].flatMap(([from, to]) => {
    const [my, other] = [mineById.get(from), written.get(to)]
    return my && other && my.deletedAt === null && other.spaceId === spaceId ? [{ mine: my, shared: other }] : []
  })
}

async function mergeOne(tx: Db, { mineId, sharedId, same }: MergeRequest): Promise<MergeResult> {
  const prepared = await prepareMerge(tx, mineId, sharedId, { same })
  const { plan, mine, shared, spaceId } = prepared
  const added = rowsToAdd(plan, mine)
  const patches = [...plan.patch, ...plan.delete]
  observeClocks([...patches, ...added, ...plan.sections, ...(plan.project ? [plan.project] : [])])

  const patchedProjects = plan.project ? await applyPatch(tx, projects, prepared.sharedRow, plan.project) : []
  const sharedTasks = new Map(shared.tasks.map((task) => [task.id, task]))
  const patchedTasks: Written[] = []
  for (const patch of patches) patchedTasks.push(...(await applyPatch(tx, tasks, sharedTasks.get(patch.id), patch)))
  await insertAdded(tx, plan, added)

  const pairs = await mergedPairs(tx, prepared)
  const personal = await carryPersonalFields(tx, pairs)
  const copiedFiles = await carryAttachments(tx, pairs, spaceId)
  const removed = await removeMyCopy(tx, mineId, { sections: mine.sections ?? [], tasks: mine.tasks })
  const visible = added.filter(({ deletedAt }) => deletedAt === null)
  const created = {
    sections: plan.sections.map(({ id }) => id),
    tasks: visible.map(({ id }) => id),
    attachments: copiedFiles,
  }
  return {
    sharedId,
    added: visible.filter(({ parentId }) => parentId === null).length,
    undo: { spaceId, mineId, created, patchedProjects, patchedTasks, personal, removed },
  }
}

/**
 * Brings my private lists into the shared lists they are copies of, then removes my copies. What I had set for myself
 * alone follows the tasks. All of it or nothing is written.
 */
export function mergeOwnCopies(db: Db, requests: readonly MergeRequest[]): Promise<MergeResult[]> {
  return db.transaction(async (tx) => {
    const results: MergeResult[] = []
    for (const request of requests) results.push(await mergeOne(tx, request))
    return results
  })
}

export async function mergeOwnCopy(
  db: Db,
  mineId: string,
  sharedId: string,
  { same }: MergeChoices = {},
): Promise<MergeResult> {
  const [result] = await mergeOwnCopies(db, [{ mineId, sharedId, same }])
  if (!result) throw new Error(labels.merge.failed)
  return result
}

/**
 * The source to give back with the previous values. The merged row counts its clocks from its first reading, and the
 * values that come back have new ones: each says again whether it was read or edited.
 */
function sourceAfterUndo(source: ImportSource, { before, stamps }: Written, clocks: FieldClocks): ImportSource {
  const settled: Record<string, SettledValue> = { ...source.settled }
  for (const [field, clock] of Object.entries(clocks)) {
    const { edited, at } = stamps[field] ?? { edited: true, at: Date.parse(clock) }
    settled[field] = edited ? { clock, editedAt: new Date(at).toISOString() } : { clock }
  }
  const { mergedSince = source.mergedSince, importedAt } = (before.source as ImportSource | null | undefined) ?? source
  return { ...source, mergedSince: mergedSince ?? importedAt, settled }
}

async function revertPatches(db: Db, table: PatchedTable, written: readonly Written[]): Promise<void> {
  for (const one of written) {
    const { id, before, after } = one
    const [row] = await db.select().from(table).where(eq(table.id, id))
    if (!row) continue
    const current: Values = { ...row }
    const reverted = Object.keys(after).filter((field) => sameValue(current[field], after[field]))
    if (reverted.length === 0) continue
    const stamp = touched()
    const clocks = Object.fromEntries(reverted.map((field) => [field, stamp.updatedAt]))
    const values: Values = pick(before, reverted)
    const source = (reverted.includes("source") ? values.source : row.source) as ImportSource | null
    const restored = source && sourceAfterUndo(source, one, clocks)
    await db
      .update(table)
      .set({ ...values, source: restored, clocks: { ...row.clocks, ...clocks, source: stamp.updatedAt }, ...stamp })
      .where(eq(table.id, id))
  }
}

async function undoOne(tx: Db, undo: MergeUndo): Promise<void> {
  const now = nowIso()
  await setDeleted(tx, attachments, undo.created.attachments, now)
  await setDeleted(tx, tasks, undo.created.tasks, now)
  await setDeleted(tx, sections, undo.created.sections, now)
  await revertPatches(tx, tasks, undo.patchedTasks)
  await revertPatches(tx, projects, undo.patchedProjects)
  for (const { id, before, after } of undo.personal) {
    const restored: Partial<PersonalFields> = pick(before, Object.keys(after))
    await tx.update(tasks).set(restored).where(eq(tasks.id, id))
    await tx
      .update(taskOverlays)
      .set({ ...restored, ...touched() })
      .where(eq(taskOverlays.id, id))
  }
  await setDeleted(tx, projects, [undo.mineId], null)
  await setParent(tx, undo.removed.subprojects, undo.mineId)
  await setDeleted(tx, sections, undo.removed.sections, null)
  await setDeleted(tx, tasks, undo.removed.tasks, null)
  await setDeleted(tx, attachments, undo.removed.attachments, null)
}

/** Gives my lists back as they were. What the others changed in the shared lists since is left alone. */
export function undoMerges(db: Db, undos: readonly MergeUndo[]): Promise<void> {
  return db.transaction(async (tx) => {
    for (const undo of [...undos].reverse()) await undoOne(tx, undo)
  })
}

export function undoMerge(db: Db, undo: MergeUndo): Promise<void> {
  return undoMerges(db, [undo])
}
