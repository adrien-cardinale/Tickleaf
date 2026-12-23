import { describe, expect, test } from "bun:test"
import { nearestReminders, type Reminder } from "./reminder-plan"

function reminder(id: number, at: string): Reminder {
  return { id, title: `Tâche ${id}`, body: "", at: new Date(at) }
}

describe("rappels les plus proches", () => {
  test("garde les premiers à sonner, dans l’ordre", () => {
    const reminders = [reminder(1, "2026-03-03"), reminder(2, "2026-03-01"), reminder(3, "2026-03-02")]
    expect(nearestReminders(reminders, 2).map(({ id }) => id)).toEqual([2, 3])
    expect(reminders.map(({ id }) => id)).toEqual([1, 2, 3])
  })

  test("garde tout sous la limite", () => {
    expect(nearestReminders([reminder(1, "2026-03-03")], 64)).toHaveLength(1)
  })
})
