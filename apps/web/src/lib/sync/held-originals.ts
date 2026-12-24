import { clockOf, type FieldClocks } from "@tickleaf/core"
import {
  attachments,
  type Db,
  type HeldMoveRow,
  heldMoves,
  PERSONAL_FIELDS,
  type TaskRow,
  taskOverlays,
  tasks,
} from "@tickleaf/db"
import { and, eq, inArray, isNull, or, type SQLiteColumn } from "@tickleaf/db/orm"
import { newId, touched } from "../services/clock"
import { HELD_TABLES, type HeldKind, hasHeldMoves, heldAmong } from "../services/held-moves"
import { hasPersonalValue, newOverlay } from "../services/personal-fields"
import { relocateAttachments, relocateTask } from "../services/relocation"
import { bringRow, showOverlay } from "./sync-apply"
import type { MergeableRow } from "./sync-merge"
import type { SyncPayload } from "./sync-schemas"
import { fieldsOf, SYNC_TABLES } from "./sync-tables"

// While a move is held, my other devices still show the original and can work on it. What they do there goes on to the
// copy, or the end of the wait would take it away. Their deletions do not: each may have moved the same list.

type Copy = MergeableRow & { spaceId: string }

// The copy has its own place, its own people and its own fate.
const NOT_PASSED_ON = new Set([
  ...["projectId", "sectionId", "parentId", "taskId", "deletedAt", "movedTo", "source"],
  ...["assigneeId", "createdBy", "completedBy"],
])

async function copyOf(db: Db, { kind, copyId }: Pick<HeldMoveRow, "kind" | "copyId">): Promise<Copy | null> {
  const table = HELD_TABLES[kind]
  const [copy] = await db.select().from(table).where(eq(table.id, copyId))
  return copy && copy.spaceId !== null && copy.deletedAt === null ? (copy as Copy) : null
}

function clocksFrom(row: MergeableRow, fields: readonly string[]): FieldClocks {
  return Object.fromEntries(fields.map((field) => [field, clockOf(row, field)]))
}

function valuesFrom(row: MergeableRow, fields: readonly string[]): Record<string, unknown> {
  return Object.fromEntries(fields.map((field) => [field, row[field]]))
}

async function passOnPersonalFields(db: Db, original: TaskRow, copyId: string): Promise<void> {
  const [known] = await db.select().from(taskOverlays).where(eq(taskOverlays.id, copyId))
  if (!known && !hasPersonalValue(original)) return
  const overlay = known ?? newOverlay(copyId, original)
  const values = valuesFrom(original, PERSONAL_FIELDS)
  const clocks = { ...known?.clocks, ...clocksFrom(original, PERSONAL_FIELDS) }
  await bringRow(db, "taskOverlays", { ...overlay, ...values, clocks })
  await showOverlay(db, copyId)
}

async function passOnChanges(db: Db, kind: HeldKind, received: readonly { id: string }[]): Promise<void> {
  const targets = await heldTargets(db, kind)
  const ids = [...new Set(received.map(({ id }) => id))].filter((id) => targets.has(id))
  if (ids.length === 0) return
  const table = HELD_TABLES[kind]
  const entry = SYNC_TABLES.find(({ name }) => name === kind)
  const originals: MergeableRow[] = await db.select().from(table).where(inArray(table.id, ids))
  const held = await heldAmong(db, originals)
  for (const original of originals) {
    const move = held.get(original.id)
    const copy = move ? await copyOf(db, move) : null
    if (!entry || !copy) continue
    const fields = fieldsOf(entry, copy.spaceId).filter((field) => !NOT_PASSED_ON.has(field))
    const clocks = { ...copy.clocks, ...clocksFrom(original, fields) }
    await bringRow(db, kind, { ...copy, ...valuesFrom(original, fields), clocks }, copy.spaceId)
    if (kind === "tasks") await passOnPersonalFields(db, original as unknown as TaskRow, copy.id)
  }
}

async function heldTargets(db: Db, kind: HeldKind): Promise<Map<string, string>> {
  const rows = await db.select().from(heldMoves).where(eq(heldMoves.kind, kind))
  return new Map(rows.map(({ id, copyId }) => [id, copyId]))
}

async function takeNewTasks(db: Db): Promise<void> {
  const [lists, sections, parents] = [
    await heldTargets(db, "projects"),
    await heldTargets(db, "sections"),
    await heldTargets(db, "tasks"),
  ]
  const isHeld = (column: SQLiteColumn, kind: HeldKind) =>
    inArray(column, db.select({ id: heldMoves.id }).from(heldMoves).where(eq(heldMoves.kind, kind)))
  const added = await db
    .select()
    .from(tasks)
    .where(
      and(
        isNull(tasks.spaceId),
        isNull(tasks.deletedAt),
        or(isHeld(tasks.projectId, "projects"), isHeld(tasks.parentId, "tasks")),
      ),
    )
  for (const row of added) {
    const [projectId, parentId] = [lists.get(row.projectId ?? "") ?? null, parents.get(row.parentId ?? "") ?? null]
    const home = parentId ? { kind: "tasks", copyId: parentId } : { kind: "projects", copyId: projectId ?? "" }
    const copy = await copyOf(db, home as Pick<HeldMoveRow, "kind" | "copyId">)
    if (!copy) continue
    const placement = { projectId, sectionId: sections.get(row.sectionId ?? "") ?? null }
    const moved = await relocateTask(db, row, copy.spaceId, placement)
    if (parentId === null) continue
    const copyId = moved.tasks[0]?.[1] ?? ""
    await db
      .update(tasks)
      .set({ parentId, ...touched() })
      .where(eq(tasks.id, copyId))
  }
}

async function takeNewAttachments(db: Db): Promise<void> {
  const rows = await db
    .selectDistinct({ taskId: attachments.taskId, copyId: heldMoves.copyId })
    .from(attachments)
    .innerJoin(heldMoves, and(eq(heldMoves.id, attachments.taskId), eq(heldMoves.kind, "tasks")))
    .where(and(isNull(attachments.spaceId), isNull(attachments.deletedAt)))
  for (const { taskId, copyId } of rows) {
    const copy = await copyOf(db, { kind: "tasks", copyId })
    if (copy) await relocateAttachments(db, new Map([[taskId, copyId]]), { spaceId: copy.spaceId, moveId: newId() })
  }
}

/** Passes on to the copies what my other devices just did to the originals. */
export async function followHeldOriginals(db: Db, payloads: readonly SyncPayload[]): Promise<void> {
  if (!(await hasHeldMoves(db))) return
  for (const kind of Object.keys(HELD_TABLES) as HeldKind[]) {
    const received = payloads.flatMap((payload): { id: string }[] => payload[kind])
    await passOnChanges(db, kind, received)
  }
  await takeNewTasks(db)
  await takeNewAttachments(db)
}
