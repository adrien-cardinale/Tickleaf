import { describe, expect, test } from "bun:test"
import { nextOccurrence, nextRepetition, type Recurrence } from "./recurrence"

const FRIDAY = "2026-10-16"

describe("nextOccurrence", () => {
  test("moves a task due today to the next occurrence", () => {
    expect(nextOccurrence(FRIDAY, { unit: "day", interval: 1 }, FRIDAY)).toBe("2026-10-17")
    expect(nextOccurrence(FRIDAY, { unit: "week", interval: 2 }, FRIDAY)).toBe("2026-10-30")
    expect(nextOccurrence(FRIDAY, { unit: "year", interval: 1 }, FRIDAY)).toBe("2027-10-16")
  })

  test("skips the weekend for working days", () => {
    expect(nextOccurrence(FRIDAY, { unit: "weekday", interval: 1 }, FRIDAY)).toBe("2026-10-19")
  })

  test("keeps the day of the month, clamped to short months", () => {
    expect(nextOccurrence("2026-01-31", { unit: "month", interval: 1 }, "2026-01-31")).toBe("2026-02-28")
    expect(nextOccurrence("2026-01-31", { unit: "month", interval: 1 }, "2026-03-01")).toBe("2026-03-31")
  })

  test("skips missed occurrences of an overdue task", () => {
    expect(nextOccurrence("2026-10-05", { unit: "week", interval: 1 }, FRIDAY)).toBe("2026-10-19")
    expect(nextOccurrence("2026-10-01", { unit: "day", interval: 1 }, FRIDAY)).toBe("2026-10-17")
  })

  test("advances one step for a task completed early", () => {
    expect(nextOccurrence("2026-10-20", { unit: "day", interval: 3 }, FRIDAY)).toBe("2026-10-23")
  })

  test("starts from today without a due date", () => {
    expect(nextOccurrence(null, { unit: "day", interval: 1 }, FRIDAY)).toBe("2026-10-17")
  })
})

describe("nextRepetition", () => {
  function completedOnTime(due: string, recurrence: Recurrence, times: number): string[] {
    const dates: string[] = []
    let current = { due, recurrence }
    for (let count = 0; count < times; count += 1) {
      current = nextRepetition(current.due, current.recurrence, current.due)
      dates.push(current.due)
    }
    return dates
  }

  test("returns to the original day after a short month", () => {
    expect(completedOnTime("2026-01-31", { unit: "month", interval: 1 }, 5)).toEqual([
      "2026-02-28",
      "2026-03-31",
      "2026-04-30",
      "2026-05-31",
      "2026-06-30",
    ])
    expect(completedOnTime("2026-01-30", { unit: "month", interval: 1 }, 2)).toEqual(["2026-02-28", "2026-03-30"])
  })

  test("returns to 29 February in leap years", () => {
    expect(completedOnTime("2028-02-29", { unit: "year", interval: 1 }, 4)).toEqual([
      "2029-02-28",
      "2030-02-28",
      "2031-02-28",
      "2032-02-29",
    ])
  })

  test("records the anchor day only while the date is clamped", () => {
    const monthly: Recurrence = { unit: "month", interval: 1 }
    const clamped = nextRepetition("2026-01-31", monthly, "2026-01-31")
    expect(clamped).toEqual({ due: "2026-02-28", recurrence: { ...monthly, anchorDay: 31 } })
    expect(nextRepetition(clamped.due, clamped.recurrence, clamped.due)).toEqual({
      due: "2026-03-31",
      recurrence: monthly,
    })
    expect(nextRepetition("2026-02-28", monthly, "2026-02-28").recurrence).toEqual(monthly)
  })

  test("anchors on today without a due date", () => {
    expect(nextRepetition(null, { unit: "month", interval: 1 }, "2026-01-31").recurrence.anchorDay).toBe(31)
  })

  test("records no anchor day for other units", () => {
    expect(nextRepetition("2026-01-31", { unit: "day", interval: 1 }, "2026-01-31").recurrence).toEqual({
      unit: "day",
      interval: 1,
    })
  })

  test("gives the same date as nextOccurrence", () => {
    const recurrence: Recurrence = { unit: "month", interval: 1, anchorDay: 31 }
    expect(nextOccurrence("2026-02-28", recurrence, "2026-04-02")).toBe("2026-04-30")
    expect(nextRepetition("2026-02-28", recurrence, "2026-04-02").due).toBe("2026-04-30")
  })
})
