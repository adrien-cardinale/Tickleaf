import { describe, expect, test } from "bun:test"
import type { Recurrence } from "@tickleaf/core"
import { formatDateTime, formatLongDate, formatShortDate, recurrenceLabel } from "./format"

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

describe("nom d’une répétition", () => {
  const label = (rule: Partial<Recurrence>, due?: string) =>
    recurrenceLabel({ unit: "month", interval: 1, ...rule }, due)

  test("nomme les jours de la semaine dans l’ordre, à partir du lundi", () => {
    expect(label({ unit: "week", weekdays: [0, 4, 1] })).toBe("Chaque lundi, jeudi et dimanche")
    expect(label({ unit: "week", interval: 2, weekdays: [1, 4] })).toBe("Toutes les 2 semaines, lundi et jeudi")
    expect(label({ unit: "week", weekdays: [1, 2, 3, 4, 5] })).toBe("Chaque jour ouvré")
  })

  test("nomme le énième jour du mois", () => {
    expect(label({ nth: { index: -1, weekdays: [5] } })).toBe("Chaque mois, le dernier vendredi")
    expect(label({ interval: 3, nth: { index: 1, weekdays: [1, 2, 3, 4, 5] } })).toBe(
      "Tous les 3 mois, le premier jour ouvré",
    )
    expect(label({ nth: { index: -1, weekdays: [0, 1, 2, 3, 4, 5, 6] } })).toBe("Chaque mois, le dernier jour")
  })

  test("nomme le mois d’une règle annuelle d’après l’échéance", () => {
    const yearly: Partial<Recurrence> = { unit: "year", nth: { index: 1, weekdays: [1] } }
    expect(label(yearly, "2026-09-07")).toBe("Chaque année, le premier lundi de septembre")
    expect(label(yearly, "2026-08-03")).toBe("Chaque année, le premier lundi d’août")
  })

  test("dit la fin de la série", () => {
    expect(label({ unit: "day", until: "2027-03-03" })).toBe("Chaque jour, jusqu’au 3 mars 2027")
    expect(label({ unit: "day", remaining: 5 })).toBe("Chaque jour, encore 5 fois")
    expect(label({ unit: "day", remaining: 1 })).toBe("Chaque jour, dernière fois")
  })
})
