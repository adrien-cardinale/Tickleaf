import type { Task } from "@tickleaf/core"
import { type Db, type TaskOverlayRow, type TaskRow, taskOverlays } from "@tickleaf/db"
import { nowIso, touched } from "./clock"

export const PERSONAL_FIELDS = ["reminderAt", "focusDate", "place"] as const

export type PersonalFields = Pick<Task, (typeof PERSONAL_FIELDS)[number]>

type TaskPatch = Partial<Omit<TaskRow, "id" | "spaceId">>
type SplitPatch = { personal: Partial<PersonalFields>; shared: TaskPatch }

function isPersonal(field: string): boolean {
  return (PERSONAL_FIELDS as readonly string[]).includes(field)
}

function sameValue(left: unknown, right: unknown): boolean {
  return left === right || JSON.stringify(left) === JSON.stringify(right)
}

export function changesTo(row: TaskRow, patch: TaskPatch): TaskPatch {
  const known: Record<string, unknown> = row
  const changed = Object.entries(patch).filter(
    ([field, value]) => value !== undefined && !sameValue(known[field], value),
  )
  return Object.fromEntries(changed) as TaskPatch
}

export function splitPatch(patch: TaskPatch): SplitPatch {
  const entries = Object.entries(patch)
  return {
    personal: Object.fromEntries(entries.filter(([field]) => isPersonal(field))) as Partial<PersonalFields>,
    shared: Object.fromEntries(entries.filter(([field]) => !isPersonal(field))) as TaskPatch,
  }
}

export function isEmptyPatch(patch: object): boolean {
  return Object.keys(patch).length === 0
}

export function hasPersonalValue(task: PersonalFields): boolean {
  return PERSONAL_FIELDS.some((field) => task[field] !== null)
}

export function newOverlay(
  taskId: string,
  { reminderAt = null, focusDate = null, place = null }: Partial<PersonalFields>,
  timestamp = nowIso(),
): Omit<TaskOverlayRow, "clocks"> {
  return {
    id: taskId,
    reminderAt,
    focusDate,
    place,
    createdAt: timestamp,
    deletedAt: null,
    ...touched(timestamp),
  }
}

export async function saveOverlay(db: Db, taskId: string, personal: Partial<PersonalFields>): Promise<void> {
  await db
    .insert(taskOverlays)
    .values(newOverlay(taskId, personal))
    .onConflictDoUpdate({ target: taskOverlays.id, set: { ...personal, deletedAt: null, ...touched() } })
}
