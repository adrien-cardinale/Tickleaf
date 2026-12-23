import { describe, expect, test } from "bun:test"
import { sortManually } from "@tickleaf/core"
import { insertAmongSiblings, type PositionedTask, positionChanges } from "./reordering"

function row(id: string, position: number, createdAt = "2026-01-01"): PositionedTask {
  return { id, position, createdAt }
}

function idsOf(tasks: readonly PositionedTask[]): string[] {
  return tasks.map((task) => task.id)
}

function orderAfterChanges(sequence: readonly PositionedTask[]): string[] {
  const changes = new Map(positionChanges(sequence).map(({ id, position }) => [id, position]))
  return idsOf(sortManually(sequence.map((task) => ({ ...task, position: changes.get(task.id) ?? task.position }))))
}

function permutations<T>(items: readonly T[]): T[][] {
  if (items.length <= 1) return [[...items]]
  return items.flatMap((item, index) =>
    permutations([...items.slice(0, index), ...items.slice(index + 1)]).map((rest) => [item, ...rest]),
  )
}

describe("positionChanges", () => {
  test("changes nothing when the order is already right", () => {
    expect(positionChanges([row("a", 0), row("b", 4), row("c", 9)])).toEqual([])
    expect(positionChanges([])).toEqual([])
  })

  test("writes a single row when the last task moves first", () => {
    const changes = positionChanges([row("d", 3), row("a", 0), row("b", 1), row("c", 2)])
    expect(idsOf(changes as PositionedTask[])).toEqual(["d"])
  })

  test("separates tasks that share a position", () => {
    const sequence = [row("b", 0, "2026-01-02"), row("a", 0, "2026-01-01")]
    expect(positionChanges(sequence)).toHaveLength(1)
    expect(orderAfterChanges(sequence)).toEqual(["b", "a"])
  })

  test("always produces the requested order with integer positions", () => {
    const tasks = [
      row("a", 0, "2026-01-01"),
      row("b", 0, "2026-01-01"),
      row("c", 0, "2026-01-03"),
      row("d", 1, "2026-01-02"),
      row("e", 7, "2026-01-01"),
    ]
    for (const sequence of permutations(tasks)) {
      expect(orderAfterChanges(sequence)).toEqual(idsOf(sequence))
      expect(positionChanges(sequence).every(({ position }) => Number.isInteger(position))).toBe(true)
    }
  })
})

describe("insertAmongSiblings", () => {
  const a = row("a", 0)
  const hidden = row("hidden", 1)
  const b = row("b", 2)
  const c = row("c", 3)
  const siblings = [a, hidden, b, c]

  test("keeps a hidden task in place when a task moves first", () => {
    expect(idsOf(insertAmongSiblings([c, a, b], siblings))).toEqual(["c", "a", "hidden", "b"])
  })

  test("puts a moved task right after its new predecessor", () => {
    const d = row("d", 4)
    expect(idsOf(insertAmongSiblings([a, d, b, c], [...siblings, d]))).toEqual(["a", "d", "hidden", "b", "c"])
  })

  test("returns the current order when nothing moves", () => {
    expect(idsOf(insertAmongSiblings([a, b, c], siblings))).toEqual(["a", "hidden", "b", "c"])
  })
})
