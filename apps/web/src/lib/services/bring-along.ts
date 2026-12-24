import { descendantIdsOf } from "@tickleaf/core"
import { type attachments, type Db, type ProjectRow, projects, sections, type TaskRow, tasks } from "@tickleaf/db"
import { and, eq, inArray, isNull, type SQLiteColumn } from "@tickleaf/db/orm"
import {
  type IdPair,
  moveIdFor,
  relocateAttachments,
  relocateProjects,
  relocateSections,
  relocateTask,
  selectByIds,
} from "./relocation"

/** From each row that left to the one that now stands for it. */
export type Links = Record<"projects" | "sections" | "tasks", ReadonlyMap<string, string>>
type Logs = { from: string | null; to: string | null }
type HangingTable = typeof projects | typeof sections | typeof tasks | typeof attachments

function aliveUnder(table: HangingTable, parent: SQLiteColumn, ids: string[], from: string | null) {
  const inLog = from === null ? isNull(table.spaceId) : eq(table.spaceId, from)
  return and(inArray(parent, ids), inLog, isNull(table.deletedAt))
}

/** The sublists added to a list. Only on the way back: an archived one never follows its list into a group. */
export async function bringSublists(db: Db, { projects: lists }: Links, { from, to }: Logs): Promise<void> {
  const roots = await selectByIds([...lists.keys()], (ids) =>
    db
      .select()
      .from(projects)
      .where(aliveUnder(projects, projects.parentId, ids, from)),
  )
  if (roots.length === 0) return
  const inLog = from === null ? isNull(projects.spaceId) : eq(projects.spaceId, from)
  const known: ProjectRow[] = await db
    .select()
    .from(projects)
    .where(and(inLog, isNull(projects.deletedAt)))
  for (const root of roots) {
    const below = new Set(descendantIdsOf(known, root.id))
    const rows = [root, ...known.filter(({ id }) => id !== root.id && below.has(id))]
    await relocateProjects(db, rows, to, lists.get(root.parentId ?? "") ?? null)
  }
}

async function bringSections(db: Db, { projects: lists }: Links, { from, to }: Logs): Promise<IdPair[]> {
  const rows = await selectByIds([...lists.keys()], (ids) =>
    db
      .select()
      .from(sections)
      .where(aliveUnder(sections, sections.projectId, ids, from)),
  )
  return relocateSections(db, rows, lists, { spaceId: to, moveId: moveIdFor(from, to) })
}

async function bringTasks(db: Db, links: Links, { from, to }: Logs): Promise<void> {
  const listed = await selectByIds([...links.projects.keys()], (ids) =>
    db
      .select()
      .from(tasks)
      .where(aliveUnder(tasks, tasks.projectId, ids, from)),
  )
  const steps = await selectByIds([...links.tasks.keys()], (ids) =>
    db
      .select()
      .from(tasks)
      .where(aliveUnder(tasks, tasks.parentId, ids, from)),
  )
  const rows: TaskRow[] = [...new Map([...listed, ...steps].map((row) => [row.id, row])).values()]
  const ids = new Set(rows.map(({ id }) => id))
  // The steps of a task go along with it.
  for (const row of rows.filter(({ parentId }) => !ids.has(parentId ?? ""))) {
    await relocateTask(db, row, to, {
      projectId: links.projects.get(row.projectId ?? "") ?? null,
      sectionId: links.sections.get(row.sectionId ?? "") ?? null,
      parentId: links.tasks.get(row.parentId ?? "") ?? null,
    })
  }
}

/**
 * Moves to another log everything that hangs on rows that left for it, and puts it back in its place there: what was
 * added to a list or a task by someone who did not know yet that it was leaving.
 */
export async function bringAlong(db: Db, links: Links, logs: Logs): Promise<void> {
  const added = await bringSections(db, links, logs)
  await bringTasks(db, { ...links, sections: new Map([...links.sections, ...added]) }, logs)
  await relocateAttachments(db, links.tasks, { spaceId: logs.to, moveId: moveIdFor(logs.from, logs.to) })
}
