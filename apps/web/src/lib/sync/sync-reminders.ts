import { clockOf, movedReminder } from "@tickleaf/core"
import { type Db, type TaskRow, taskOverlays } from "@tickleaf/db"
import { eq } from "@tickleaf/db/orm"

const DUE_FIELDS = ["due", "dueTime", "dueTimeZone"] as const

export type DatedRow = Pick<TaskRow, "id" | (typeof DUE_FIELDS)[number] | "createdAt" | "clocks">

export function latestOf(first: string, ...others: string[]): string {
  return others.reduce((latest, clock) => (Date.parse(clock) > Date.parse(latest) ? clock : latest), first)
}

export function justAfter(timestamp: string): string {
  return new Date(Date.parse(timestamp) + 1).toISOString()
}

/**
 * Someone moved the due date of a shared task, by completing one that repeats for instance: my reminder follows, as it
 * does when I move the date myself. The change is dated from its cause, so that all my devices write the same one and
 * a reminder chosen since then stays. Returns whether the reminder moved.
 */
export async function moveOwnReminder(db: Db, previous: TaskRow, next: DatedRow): Promise<boolean> {
  if (previous.reminderAt === null || DUE_FIELDS.every((field) => previous[field] === next[field])) return false
  const [overlay] = await db.select().from(taskOverlays).where(eq(taskOverlays.id, next.id))
  if (!overlay || overlay.deletedAt !== null) return false
  const reminderAt = movedReminder(previous, next)
  const clock = justAfter(latestOf(clockOf(next, "due"), clockOf(next, "dueTime"), clockOf(next, "dueTimeZone")))
  if (reminderAt === overlay.reminderAt || Date.parse(clockOf(overlay, "reminderAt")) >= Date.parse(clock)) return false
  const changes = {
    reminderAt,
    updatedAt: latestOf(overlay.updatedAt, clock),
    clocks: { ...overlay.clocks, reminderAt: clock },
  }
  // In two steps, like every change that carries its own clocks: a null version alone counts as a local edit.
  await db
    .update(taskOverlays)
    .set({ ...changes, syncVersion: 0 })
    .where(eq(taskOverlays.id, overlay.id))
  await db.update(taskOverlays).set({ syncVersion: null }).where(eq(taskOverlays.id, overlay.id))
  return true
}
