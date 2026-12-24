import { clockOf, type FieldClocks } from "@tickleaf/core"
import { type Db, type TaskOverlayRow, taskOverlays } from "@tickleaf/db"
import { eq } from "@tickleaf/db/orm"
import { bringRow, showOverlay } from "../sync/sync-apply"
import type { MergeableRow } from "../sync/sync-merge"
import { fieldsOf, PERSONAL_LOG, SYNC_TABLES } from "../sync/sync-tables"
import type { HeldKind } from "./held-moves"
import { hasPersonalValue, newOverlay, PERSONAL_FIELDS, type PersonalFields } from "./personal-fields"

/** A row that moved, or what it became, in its own log. */
export type MovedRow = MergeableRow & { spaceId: string | null }

// Each side of a move has its own place, its own people and its own fate.
const NOT_CARRIED = new Set([
  ...["projectId", "sectionId", "parentId", "taskId", "deletedAt", "archivedAt", "movedTo", "source"],
  ...["assigneeId", "createdBy", "completedBy"],
])

function isPersonal(field: string): boolean {
  return (PERSONAL_FIELDS as readonly string[]).includes(field)
}

function clocksFrom(row: MergeableRow, fields: readonly string[]): FieldClocks {
  return Object.fromEntries(fields.map((field) => [field, clockOf(row, field)]))
}

function valuesFrom(row: MergeableRow, fields: readonly string[]): Record<string, unknown> {
  return Object.fromEntries(fields.map((field) => [field, row[field]]))
}

/** On a shared task, the clocks of my own fields are those of the overlay. */
export function withOverlayClocks(row: MovedRow, overlay: TaskOverlayRow | undefined): MovedRow {
  if (!overlay) return row
  const clocks = clocksFrom(overlay as unknown as MergeableRow, PERSONAL_FIELDS)
  return { ...row, clocks: { ...row.clocks, ...clocks } }
}

async function carryToOverlay(db: Db, from: MovedRow, taskId: string, fields: readonly string[]): Promise<void> {
  const [known] = await db.select().from(taskOverlays).where(eq(taskOverlays.id, taskId))
  const own = from as unknown as PersonalFields
  if (!known && !hasPersonalValue(own)) return
  const overlay = known ?? newOverlay(taskId, own)
  const clocks = { ...known?.clocks, ...clocksFrom(from, fields) }
  await bringRow(db, "taskOverlays", { ...overlay, ...valuesFrom(from, fields), clocks })
  await showOverlay(db, taskId)
}

/** Merges into a row what was done to its counterpart in another log, field by field. */
export async function carryChanges(
  db: Db,
  kind: HeldKind,
  { from, to, since }: { from: MovedRow; to: MovedRow; since?: string },
): Promise<void> {
  const entry = SYNC_TABLES.find(({ name }) => name === kind)
  if (!entry) return
  const isRecent = (field: string) => since === undefined || Date.parse(clockOf(from, field)) > Date.parse(since)
  const fields = fieldsOf(entry, PERSONAL_LOG).filter((field) => !NOT_CARRIED.has(field) && isRecent(field))
  const written = to.spaceId === null ? fields : fields.filter((field) => !isPersonal(field))
  if (written.length > 0) {
    const clocks = { ...to.clocks, ...clocksFrom(from, written) }
    await bringRow(db, kind, { ...to, ...valuesFrom(from, written), clocks }, to.spaceId)
  }
  const personal = fields.filter(isPersonal)
  if (to.spaceId !== null && personal.length > 0) await carryToOverlay(db, from, to.id, personal)
}
