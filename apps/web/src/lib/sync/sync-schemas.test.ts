import { describe, expect, test } from "bun:test"
import { taskRowSchema } from "./sync-schemas"

const ROW = {
  id: "task-1",
  createdAt: "2026-01-31T08:00:00.000Z",
  updatedAt: "2026-01-31T08:00:00.000Z",
  deletedAt: null,
  title: "Loyer",
  description: "",
  due: "2026-02-28",
  priority: 4,
  projectId: null,
  position: 0,
  completedAt: null,
}

describe("répétition synchronisée", () => {
  test("accepte une répétition sans jour d’origine", () => {
    const recurrence = { unit: "month", interval: 1 }
    expect(taskRowSchema.parse({ ...ROW, recurrence }).recurrence).toEqual({ unit: "month", interval: 1 })
  })

  test("garde le jour d’origine", () => {
    const recurrence = { unit: "month", interval: 1, anchorDay: 31 }
    expect(taskRowSchema.parse({ ...ROW, recurrence }).recurrence).toEqual({
      unit: "month",
      interval: 1,
      anchorDay: 31,
    })
  })

  test("refuse un jour d’origine impossible", () => {
    const recurrence = { unit: "month", interval: 1, anchorDay: 32 }
    expect(taskRowSchema.safeParse({ ...ROW, recurrence }).success).toBe(false)
  })
})

test("garde la marque d’une valeur retenue, sans quoi un titre vide passerait pour lu", () => {
  const importedAt = "2026-01-31T08:00:00.000Z"
  const settled = { title: { clock: importedAt, withheld: true } }
  const source = { provider: "microsoft-todo" as const, id: "AAMk", importedAt, settled }
  expect(taskRowSchema.parse({ ...ROW, source }).source).toEqual(source)
})
