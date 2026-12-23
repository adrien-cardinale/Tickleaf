import { type ImportSource, PROJECT_COLORS, type ProjectColor } from "@tickleaf/core"
import { type Db, type NewProjectRow, projects, sections, tasks } from "@tickleaf/db"
import { and, eq, inArray, isNull } from "@tickleaf/db/orm"
import type { GraphList, TodoList } from "./graph-types"
import type { ImportIndex, RowRef } from "./import-index"
import { isDefaultList, nameOfList } from "./read-account"
import { type ImportStamps, reviveRow, updateRow, wasTouchedInTickleaf } from "./reconcile"
import type { MappedField, ReportBuilder } from "./report"
import { rowIdFor, sourceKey } from "./source-ids"
import { sourceForSpace } from "./source-origin"

/** Where the tasks of a list go. */
export type Placement = {
  projectId: string | null
  spaceId: string | null
  /** The list was removed in Tickleaf: its tasks are not brought back. */
  removed: boolean
}

export type ListContext = {
  index: ImportIndex
  stamps: ImportStamps
  accountKey: string | null
  restoreDeleted: boolean
  report: ReportBuilder
}

const INBOX: Placement = { projectId: null, spaceId: null, removed: false }
const HANDLED_FIELDS: ReadonlySet<string> = new Set<keyof GraphList>([
  "id",
  "displayName",
  "isOwner",
  "isShared",
  "wellknownListName",
])

/** Microsoft does not give the colour of a list, so each one gets the next colour. */
function colorAt(position: number): ProjectColor {
  const colors = PROJECT_COLORS.filter((color) => color !== "gray")
  return colors[position % colors.length] ?? "blue"
}

function unknownFields(list: GraphList): [string, string][] {
  return Object.entries(list).flatMap(([field, value]) => {
    if (HANDLED_FIELDS.has(field) || field.includes("@odata.") || value === null || value === undefined) return []
    return [[field, typeof value === "string" ? value : JSON.stringify(value)]]
  })
}

/** Not read in full until its tasks are saved: an interrupted import must not make the others look deleted. */
function sourceOf(list: GraphList, { stamps, accountKey }: ListContext): ImportSource {
  return {
    provider: "microsoft-todo",
    id: list.id,
    importedAt: stamps.imported,
    fullReadAt: null,
    shared: list.isShared === true,
    owned: list.isOwner !== false,
    extra: {
      ...Object.fromEntries(unknownFields(list)),
      ...(accountKey === null ? {} : { account: accountKey }),
      list: sourceKey(list.id),
    },
  }
}

function recordList({ list, complete }: TodoList, { report }: ListContext): void {
  const fields: MappedField[] = Object.entries(list).flatMap(([field, value]) =>
    HANDLED_FIELDS.has(field) && field !== "id" && value !== null ? [{ field, outcome: "moved" as const }] : [],
  )
  for (const [field, value] of unknownFields(list)) {
    fields.push({ field, outcome: "lost", reason: "unknownField", value: value.slice(0, 200) })
  }
  if (complete === false) fields.push({ field: "tasks", outcome: "lost", reason: "listUnreadable" })
  report.record("list", fields, { list: nameOfList(list), title: nameOfList(list), taskId: null })
}

async function createList(db: Db, list: GraphList, context: ListContext): Promise<Placement> {
  const { index, stamps, report } = context
  const position = index.nextProjectPosition
  index.nextProjectPosition += 1
  const row: NewProjectRow = {
    id: rowIdFor("list", null, list.id),
    name: nameOfList(list),
    color: colorAt(position),
    position,
    createdAt: stamps.imported,
    updatedAt: stamps.imported,
    source: sourceOf(list, context),
  }
  await db.insert(projects).values(row)
  report.lists.created += 1
  return { projectId: row.id, spaceId: null, removed: false }
}

async function updateList(db: Db, ref: RowRef, list: GraphList, context: ListContext): Promise<Placement> {
  const { stamps, report, restoreDeleted } = context
  const [row] = await db.select().from(projects).where(eq(projects.id, ref.id))
  if (!row) return createList(db, list, context)
  const incoming = { name: nameOfList(list) }
  const read = sourceOf(list, context)
  const source = row.spaceId === null ? read : sourceForSpace(read, list.isShared === true)
  if (row.deletedAt !== null) {
    if (!restoreDeleted) {
      report.lists.skipped += 1
      return { projectId: null, spaceId: row.spaceId, removed: true }
    }
    await db
      .update(projects)
      .set(reviveRow(row, incoming, source, stamps))
      .where(eq(projects.id, row.id))
    report.lists.created += 1
    return { projectId: row.id, spaceId: row.spaceId, removed: false }
  }
  // The date of the last reading tells which copy of a shared list is the most recent, so it is always written.
  const { changes, kept } = updateRow(row, incoming, source, { stamps, alwaysStamp: true })
  if (changes) await db.update(projects).set(changes).where(eq(projects.id, row.id))
  if (kept.length > 0) {
    const item = { list: row.name, title: row.name, taskId: null, value: incoming.name }
    report.kept.push({ ...item, reason: "changedInTickleaf", fields: kept })
  }
  if (changes && row.name !== (changes.name ?? row.name)) report.lists.updated += 1
  else report.lists.unchanged += 1
  // Archiving a list moves its open tasks to the inbox: new ones would be out of sight anywhere else.
  return row.archivedAt === null ? { projectId: row.id, spaceId: row.spaceId, removed: false } : INBOX
}

/** The default list is the inbox of its owner, unless it is shared: an inbox cannot be. */
function isInbox(list: GraphList): boolean {
  return isDefaultList(list) && list.isShared !== true
}

export async function applyLists(db: Db, lists: readonly TodoList[], context: ListContext): Promise<Placement[]> {
  const placements: Placement[] = []
  for (const entry of lists) {
    const { list } = entry
    context.report.lists.read += 1
    recordList(entry, context)
    const ref = context.index.lists.get(list.id)
    if (isInbox(list)) {
      context.report.lists.unchanged += 1
      placements.push(INBOX)
    } else placements.push(ref ? await updateList(db, ref, list, context) : await createList(db, list, context))
  }
  return placements
}

/** Once their tasks are saved: from then on, a task that the list does not hold is no longer at Microsoft. */
export async function markListsRead(
  db: Db,
  lists: readonly TodoList[],
  placements: readonly Placement[],
  { stamps }: ListContext,
): Promise<void> {
  if (lists.every(({ tasks }) => tasks.length === 0)) return
  const ids = placements.flatMap(({ projectId }, index) =>
    projectId !== null && lists[index]?.complete !== false ? [projectId] : [],
  )
  for (const row of await db.select().from(projects).where(inArray(projects.id, ids))) {
    if (row.source === null || row.deletedAt !== null) continue
    const { fullReadAt: _, ...source } = row.source
    const updatedAt = stamps.kept > row.updatedAt ? stamps.kept : row.updatedAt
    const clocks = { ...row.clocks, source: stamps.kept }
    await db.update(projects).set({ source, clocks, updatedAt, syncVersion: null }).where(eq(projects.id, row.id))
  }
}

async function holdsSomething(db: Db, projectId: string): Promise<boolean> {
  const [task] = await db
    .select({ id: tasks.id })
    .from(tasks)
    .where(and(eq(tasks.projectId, projectId), isNull(tasks.deletedAt)))
    .limit(1)
  const [section] = await db
    .select({ id: sections.id })
    .from(sections)
    .where(and(eq(sections.projectId, projectId), isNull(sections.deletedAt)))
    .limit(1)
  const [child] = await db
    .select({ id: projects.id })
    .from(projects)
    .where(and(eq(projects.parentId, projectId), isNull(projects.deletedAt)))
    .limit(1)
  return task !== undefined || section !== undefined || child !== undefined
}

/** Deletes the lists that Microsoft no longer has, unless something in Tickleaf still needs them. */
export async function deleteLists(db: Db, refs: readonly RowRef[], { stamps, report }: ListContext): Promise<void> {
  const { imported } = stamps
  const ids = refs.map((ref) => ref.id)
  for (const row of await db.select().from(projects).where(inArray(projects.id, ids))) {
    if (row.deletedAt !== null) continue
    if (wasTouchedInTickleaf(row) || (await holdsSomething(db, row.id))) {
      const item = { list: row.name, title: row.name, taskId: null, value: null }
      report.kept.push({ ...item, fields: [], reason: "changedInTickleaf" })
      continue
    }
    const updatedAt = imported > row.updatedAt ? imported : row.updatedAt
    const clocks = { ...row.clocks, deletedAt: imported }
    await db
      .update(projects)
      .set({ deletedAt: imported, updatedAt, syncVersion: null, clocks })
      .where(eq(projects.id, row.id))
    report.lists.deleted += 1
  }
}
