import { type FieldClocks, withoutEdits } from "@tickleaf/core"
import {
  type AttachmentRow,
  attachments,
  type Db,
  fileOrigins,
  type LeftSpaceContent,
  type ProjectRow,
  projects,
  sections,
  type TaskOverlayRow,
  type TaskRow,
  taskOverlays,
  tasks,
} from "@tickleaf/db"
import { and, inArray, isNull } from "@tickleaf/db/orm"
import { noteCopy } from "../files/provenance"
import { commonRows, listKeyOf, sourceForSpace, sourceInList } from "../import/source-origin"
import { newId, newIdLike, nowIso, touched } from "./clock"
import { changesTo, hasPersonalValue, newOverlay, PERSONAL_FIELDS } from "./personal-fields"

/** Pairs of ids: the row left behind, then its copy. An id never changes log, so crossing one means a new id. */
export type IdPair = readonly [from: string, to: string]

export type Relocation = { projects: IdPair[]; sections: IdPair[]; tasks: IdPair[]; attachments: IdPair[] }

export type TaskPlacement = Partial<
  Omit<TaskRow, "id" | "spaceId" | "createdAt" | "updatedAt" | "syncVersion" | "clocks">
>

type Ids = ReadonlyMap<string, string>

// Well under SQLite's limit of 32,766 values per statement, with 28 columns in a task.
const ROWS_PER_STATEMENT = 500

function chunksOf<Item>(items: readonly Item[]): Item[][] {
  const chunks: Item[][] = []
  for (let index = 0; index < items.length; index += ROWS_PER_STATEMENT) {
    chunks.push(items.slice(index, index + ROWS_PER_STATEMENT))
  }
  return chunks
}

async function selectByIds<Row>(ids: readonly string[], select: (chunk: string[]) => Promise<Row[]>): Promise<Row[]> {
  const rows: Row[] = []
  for (const chunk of chunksOf(ids)) rows.push(...(await select(chunk)))
  return rows
}

function idsOf(rows: readonly { id: string }[]): string[] {
  return rows.map((row) => row.id)
}

function pairsFor(rows: readonly { id: string }[]): IdPair[] {
  return rows.map((row) => [row.id, newIdLike(row.id)] as const)
}

function idIn(ids: Ids, id: string | null): string | null {
  return id === null ? null : (ids.get(id) ?? null)
}

function movedRow<Row extends { id: string; createdAt: string; clocks: FieldClocks }>(
  row: Row,
  ids: Ids,
  spaceId: string | null,
) {
  return { ...row, id: ids.get(row.id) ?? newId(), spaceId, deletedAt: null, ...touched() }
}

async function withSubtasks(db: Db, rows: readonly TaskRow[], spaceId: string | null): Promise<TaskRow[]> {
  const known = new Set(idsOf(rows))
  const children = await selectByIds(idsOf(rows), (ids) =>
    db
      .select()
      .from(tasks)
      .where(and(inArray(tasks.parentId, ids), isNull(tasks.deletedAt))),
  )
  return [...rows, ...children.filter((child) => !known.has(child.id) && child.spaceId === spaceId)]
}

async function overlaysOf(db: Db, taskIds: readonly string[]): Promise<Map<string, TaskOverlayRow>> {
  const rows = await selectByIds(taskIds, (ids) =>
    db
      .select()
      .from(taskOverlays)
      .where(and(inArray(taskOverlays.id, ids), isNull(taskOverlays.deletedAt))),
  )
  return new Map(rows.map((row) => [row.id, row]))
}

function splitClocks(clocks: FieldClocks): { personal: FieldClocks; shared: FieldClocks } {
  const isPersonal = ([field]: [string, string]) => (PERSONAL_FIELDS as readonly string[]).includes(field)
  const entries = Object.entries(clocks)
  return {
    personal: Object.fromEntries(entries.filter(isPersonal)),
    shared: Object.fromEntries(entries.filter((entry) => !isPersonal(entry))),
  }
}

type CopyTarget = {
  spaceId: string | null
  /** Keys of the imported lists where the copies go. */
  homeKeys: ReadonlyMap<string, string | null>
  /** Tasks that the others have at Microsoft as well. */
  common?: ReadonlySet<string>
}

type TaskCopy = { task: TaskRow; overlay: TaskOverlayRow | null }

function copyOfTask(
  row: TaskRow,
  overlay: TaskOverlayRow | undefined,
  placement: TaskPlacement,
  ids: Ids,
  { spaceId, common, homeKeys }: CopyTarget,
): TaskCopy {
  // A member id means nothing outside of its space.
  const people = { assigneeId: placement.assigneeId ?? null, createdBy: null, completedBy: null }
  const homeKey = homeKeys.get(placement.projectId ?? "") ?? null
  const readable = () => sourceInList(sourceForSpace(row.source, common?.has(row.id) ?? false), homeKey)
  const source = spaceId === null ? row.source : readable()
  const copy = { ...movedRow({ ...row, ...placement }, ids, spaceId), ...people, source }
  const changed = Object.keys(changesTo(row, placement)).map((field) => [field, copy.updatedAt])
  const clocks: FieldClocks = { ...row.clocks, ...overlay?.clocks, ...Object.fromEntries(changed) }
  if (spaceId === null) return { task: { ...copy, clocks }, overlay: null }
  const { personal, shared } = splitClocks(clocks)
  return {
    task: { ...copy, clocks: shared },
    overlay: hasPersonalValue(copy) ? { ...newOverlay(copy.id, copy), clocks: personal } : null,
  }
}

async function insertInChunks<Row>(rows: readonly Row[], insert: (chunk: Row[]) => Promise<unknown>): Promise<void> {
  for (const chunk of chunksOf(rows)) await insert(chunk)
}

type RelocatedTable = typeof projects | typeof sections | typeof tasks | typeof attachments | typeof taskOverlays

async function setDeletedAt(
  db: Db,
  table: RelocatedTable,
  ids: readonly string[],
  deletedAt: string | null,
): Promise<void> {
  const stamp = { deletedAt, ...touched() }
  for (const chunk of chunksOf(ids)) await db.update(table).set(stamp).where(inArray(table.id, chunk))
}

async function copyAttachments(db: Db, taskIds: Ids, spaceId: string | null): Promise<IdPair[]> {
  const rows: AttachmentRow[] = await selectByIds([...taskIds.keys()], (ids) =>
    db
      .select()
      .from(attachments)
      .where(and(inArray(attachments.taskId, ids), isNull(attachments.deletedAt))),
  )
  const pairs = pairsFor(rows)
  const ids = new Map(pairs)
  const copies = rows.map((row) => ({
    ...movedRow(row, ids, spaceId),
    taskId: taskIds.get(row.taskId) ?? row.taskId,
    movedTo: null,
  }))
  await insertInChunks(copies, (chunk) => db.insert(attachments).values(chunk))
  for (const row of rows) await noteCopy(db, row, { id: ids.get(row.id) ?? row.id, spaceId })
  await setDeletedAt(db, attachments, idsOf(rows), nowIso())
  return pairs
}

type TaskTarget = CopyTarget & { placementOf: (row: TaskRow) => TaskPlacement }

async function copyTasks(db: Db, roots: readonly TaskRow[], target: TaskTarget): Promise<Relocation> {
  const { spaceId, placementOf } = target
  const rows = await withSubtasks(db, roots, roots[0]?.spaceId ?? null)
  const pairs = pairsFor(rows)
  const ids: Ids = new Map(pairs)
  const overlays = await overlaysOf(db, idsOf(rows))
  const copies = rows.map((row) => {
    const placement = { ...placementOf(row), parentId: idIn(ids, row.parentId) }
    return copyOfTask(row, overlays.get(row.id), placement, ids, target)
  })
  await insertInChunks(copies, (chunk) => db.insert(tasks).values(chunk.map(({ task }) => task)))
  const newOverlays = copies.flatMap(({ overlay }) => overlay ?? [])
  await insertInChunks(newOverlays, (chunk) => db.insert(taskOverlays).values(chunk))
  const copiedAttachments = await copyAttachments(db, ids, spaceId)
  await setDeletedAt(db, tasks, idsOf(rows), nowIso())
  await setDeletedAt(db, taskOverlays, [...overlays.keys()], nowIso())
  return { projects: [], sections: [], tasks: pairs, attachments: copiedAttachments }
}

function homeKeysOf(rows: readonly Pick<ProjectRow, "id" | "source">[]): Map<string, string | null> {
  return new Map(rows.map((row) => [row.id, listKeyOf(row)]))
}

/** Re-creates a task, its subtasks and its attachments in another log, under new ids, and tombstones the originals. */
export function relocateTask(
  db: Db,
  row: TaskRow,
  spaceId: string | null,
  placement: TaskPlacement,
): Promise<Relocation> {
  const placementOf = (candidate: TaskRow) => (candidate.id === row.id ? placement : {})
  return db.transaction(async (tx) => {
    const lists = placement.projectId ? [placement.projectId] : []
    const homes = await tx.select().from(projects).where(inArray(projects.id, lists))
    return copyTasks(tx, [row], { spaceId, placementOf, homeKeys: homeKeysOf(homes) })
  })
}

// A member of two spaces could point a row of one at a project of the other: such rows stay where they are.
async function contentOf(db: Db, projectIds: readonly string[], spaceId: string | null) {
  const inSpace = <Row extends { spaceId: string | null }>(rows: Row[]) => rows.filter((row) => row.spaceId === spaceId)
  const sectionRows = await selectByIds(projectIds, (ids) =>
    db
      .select()
      .from(sections)
      .where(and(inArray(sections.projectId, ids), isNull(sections.deletedAt))),
  )
  const taskRows = await selectByIds(projectIds, (ids) =>
    db
      .select()
      .from(tasks)
      .where(and(inArray(tasks.projectId, ids), isNull(tasks.deletedAt))),
  )
  return { sectionRows: inSpace(sectionRows), taskRows: inSpace(taskRows) }
}

function rowsIn({ id }: ProjectRow, rows: readonly TaskRow[]): TaskRow[] {
  const own = new Set(rows.filter(({ projectId }) => projectId === id).map((row) => row.id))
  return rows.filter((row) => own.has(row.id) || own.has(row.parentId ?? ""))
}

// A list that was shared in Microsoft To Do comes back with the copies of the others: what was deleted here meanwhile has
// to go along, still deleted, or bringing the copies together would add it again. Only the tasks that they all had, and
// as Microsoft gave them: neither what was moved into the list, nor what was written here before deleting.
async function commonTasksOf(db: Db, rows: readonly ProjectRow[]): Promise<TaskRow[]> {
  const lists = idsOf(rows.filter((row) => row.source?.shared))
  const listed = await selectByIds(lists, (ids) => db.select().from(tasks).where(inArray(tasks.projectId, ids)))
  // A step names its task, not its list.
  const steps = await selectByIds(idsOf(listed), (ids) => db.select().from(tasks).where(inArray(tasks.parentId, ids)))
  const found = [...new Map([...listed, ...steps].map((row) => [row.id, row])).values()]
  const isMine = ({ spaceId }: TaskRow) => spaceId === null
  return rows.flatMap((list) => [...commonRows(list, rowsIn(list, found).filter(isMine))])
}

async function copyBuriedTasks(
  db: Db,
  buried: readonly TaskRow[],
  { projectIds, taskIds, ...target }: CopyTarget & { projectIds: Ids; taskIds: readonly IdPair[] },
): Promise<void> {
  const ids: Ids = new Map([...taskIds, ...pairsFor(buried)])
  const copies = buried.map((row) => {
    const placement = {
      projectId: idIn(projectIds, row.projectId),
      sectionId: null,
      parentId: idIn(ids, row.parentId),
    }
    const { task } = copyOfTask(row, undefined, placement, ids, target)
    return { ...task, deletedAt: row.deletedAt, updatedAt: row.updatedAt }
  })
  await insertInChunks(copies, (chunk) => db.insert(tasks).values(chunk))
}

/** Same as relocateTask for a project with its subprojects (`rows`, the root first), sections and tasks. */
export function relocateProjects(
  db: Db,
  rows: readonly ProjectRow[],
  spaceId: string | null,
  parentId: string | null,
): Promise<Relocation> {
  return db.transaction(async (tx) => {
    const projectPairs = pairsFor(rows)
    const projectIds: Ids = new Map(projectPairs)
    const oldIds = idsOf(rows)
    const { sectionRows, taskRows } = await contentOf(tx, oldIds, rows[0]?.spaceId ?? null)
    const sectionPairs = pairsFor(sectionRows)
    const sectionIds: Ids = new Map(sectionPairs)
    const projectCopies = rows.map((row, index) => ({
      ...movedRow(row, projectIds, spaceId),
      source: spaceId === null ? row.source : sourceForSpace(row.source, row.source?.shared === true),
      parentId: index === 0 ? parentId : idIn(projectIds, row.parentId),
    }))
    const sectionCopies = sectionRows.map((row) => ({
      ...movedRow(row, sectionIds, spaceId),
      projectId: projectIds.get(row.projectId) ?? row.projectId,
    }))
    await insertInChunks(projectCopies, (chunk) => tx.insert(projects).values(chunk))
    await insertInChunks(sectionCopies, (chunk) => tx.insert(sections).values(chunk))
    const isShared = rows[0]?.spaceId === null && spaceId !== null
    // Read before copyTasks, which marks what it moves as deleted.
    const common = isShared ? await commonTasksOf(tx, rows) : []
    const buried = common.filter(({ deletedAt }) => deletedAt !== null).map(withoutEdits)
    const target = { spaceId, homeKeys: homeKeysOf(projectCopies), common: new Set(idsOf(common)) }
    const moved = await copyTasks(tx, taskRows, {
      ...target,
      placementOf: (row) => ({
        projectId: idIn(projectIds, row.projectId),
        sectionId: idIn(sectionIds, row.sectionId),
      }),
    })
    if (isShared) await copyBuriedTasks(tx, buried, { ...target, projectIds, taskIds: moved.tasks })
    await setDeletedAt(tx, sections, idsOf(sectionRows), nowIso())
    await setDeletedAt(tx, projects, oldIds, nowIso())
    return { ...moved, projects: projectPairs, sections: sectionPairs }
  })
}

/** Personal copies of rows that are no longer in their tables, archived lists and finished tasks included. */
export async function insertPersonalCopies(db: Db, content: LeftSpaceContent): Promise<void> {
  const projectIds: Ids = new Map(pairsFor(content.projects))
  const sectionIds: Ids = new Map(pairsFor(content.sections))
  const taskIds: Ids = new Map(pairsFor(content.tasks))
  const projectCopies = content.projects.map((row) => ({
    ...movedRow(row, projectIds, null),
    parentId: idIn(projectIds, row.parentId),
  }))
  const sectionCopies = content.sections.flatMap((row) => {
    const projectId = projectIds.get(row.projectId)
    return projectId === undefined ? [] : [{ ...movedRow(row, sectionIds, null), projectId }]
  })
  const taskCopies = content.tasks.map((row) => {
    const placement = {
      projectId: idIn(projectIds, row.projectId),
      sectionId: idIn(sectionIds, row.sectionId),
      parentId: idIn(taskIds, row.parentId),
    }
    return copyOfTask(row, undefined, placement, taskIds, { spaceId: null, homeKeys: new Map() }).task
  })
  const files = content.attachments.flatMap((row) => {
    const taskId = taskIds.get(row.taskId)
    return taskId === undefined
      ? []
      : [{ row, copy: { ...row, id: newIdLike(row.id), taskId, spaceId: null, ...touched() } }]
  })
  // A content that is not on this device yet can still come from the relay of the space.
  const origins = files.map(({ row, copy }) => ({
    id: copy.id,
    sha256: row.sha256,
    fromId: row.id,
    fromSpaceId: row.spaceId,
  }))
  await insertInChunks(projectCopies, (chunk) => db.insert(projects).values(chunk))
  await insertInChunks(sectionCopies, (chunk) => db.insert(sections).values(chunk))
  await insertInChunks(taskCopies, (chunk) => db.insert(tasks).values(chunk))
  await insertInChunks(files, (chunk) => db.insert(attachments).values(chunk.map(({ copy }) => copy)))
  await insertInChunks(origins, (chunk) => db.insert(fileOrigins).values(chunk))
}

/** Brings the original rows back and tombstones the copies, whatever was done to them since. */
export function undoRelocation(db: Db, relocation: Relocation): Promise<void> {
  const from = (pairs: readonly IdPair[]) => pairs.map(([id]) => id)
  const to = (pairs: readonly IdPair[]) => pairs.map(([, id]) => id)
  return db.transaction(async (tx) => {
    const timestamp = nowIso()
    const tables = [
      [projects, relocation.projects],
      [sections, relocation.sections],
      [tasks, relocation.tasks],
      [taskOverlays, relocation.tasks],
      [attachments, relocation.attachments],
    ] as const
    for (const [table, pairs] of tables) {
      await setDeletedAt(tx, table, to(pairs), timestamp)
      await setDeletedAt(tx, table, from(pairs), null)
    }
  })
}
