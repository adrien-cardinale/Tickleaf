import { describe, expect, test } from "bun:test"
import { formatDateTime, formatLongDate, formatShortDate } from "./format"

describe("date formats", () => {
  test("keeps the French formats", () => {
    expect(formatLongDate("2026-12-14", "fr")).toBe("lundi 14 décembre")
    expect(formatShortDate("2026-12-14", "fr")).toBe("lun. 14 déc.")
    expect(formatDateTime("2026-12-14T14:30:00", "fr")).toBe("lun. 14 déc. 14:30")
  })

  test("writes English dates with a 24-hour clock", () => {
    expect(formatLongDate("2026-12-14", "en")).toBe("Monday, December 14")
    expect(formatShortDate("2026-12-14", "en")).toBe("Mon, Dec 14")
    expect(formatDateTime("2026-12-14T14:30:00", "en")).toBe("Mon, Dec 14, 14:30")
  })
})
