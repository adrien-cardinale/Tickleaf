import { describe, expect, test } from "bun:test"
import { addDays, addMonths, isIsoDate, nextDayMonth, nextWeekday, upcomingWeekday, upcomingWorkday } from "./dates"

describe("dates", () => {
  test("adds days across months and years", () => {
    expect(addDays("2026-10-31", 1)).toBe("2026-11-01")
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01")
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28")
  })

  test("validates ISO dates", () => {
    expect(isIsoDate("2026-02-28")).toBe(true)
    expect(isIsoDate("2026-02-30")).toBe(false)
    expect(isIsoDate("26-02-01")).toBe(false)
  })

  test("finds the next weekday", () => {
    expect(nextWeekday(0, "2026-10-16")).toBe("2026-10-18")
    expect(nextWeekday(5, "2026-10-16")).toBe("2026-10-23")
  })

  test("finds the upcoming weekday, today included", () => {
    expect(upcomingWeekday(5, "2026-10-16")).toBe("2026-10-16")
    expect(upcomingWeekday(1, "2026-10-16")).toBe("2026-10-19")
  })

  test("rejects impossible day and month", () => {
    expect(nextDayMonth(31, 2, "2026-10-16")).toBeNull()
    expect(nextDayMonth(30, 2, "2028-01-01")).toBeNull()
    expect(nextDayMonth(1, 13, "2026-10-16")).toBeNull()
  })

  test("finds the next 29 February", () => {
    expect(nextDayMonth(29, 2, "2026-10-16")).toBe("2028-02-29")
    expect(nextDayMonth(29, 2, "2028-02-29")).toBe("2028-02-29")
    expect(nextDayMonth(29, 2, "2028-03-01")).toBe("2032-02-29")
    expect(nextDayMonth(29, 2, "2096-03-01")).toBe("2104-02-29")
  })

  test("adds months toward a given day, clamped to short months", () => {
    expect(addMonths("2026-02-28", 1)).toBe("2026-03-28")
    expect(addMonths("2026-02-28", 1, 31)).toBe("2026-03-31")
    expect(addMonths("2026-02-28", 2, 31)).toBe("2026-04-30")
  })

  test("finds the upcoming working day, today included", () => {
    expect(upcomingWorkday("2026-10-16")).toBe("2026-10-16")
    expect(upcomingWorkday("2026-10-17")).toBe("2026-10-19")
    expect(upcomingWorkday("2026-10-18")).toBe("2026-10-19")
  })
})
