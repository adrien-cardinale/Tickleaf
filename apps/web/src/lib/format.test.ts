import { describe, expect, test } from "bun:test"
import { LANGUAGES, type Recurrence, type Weekday } from "@tickleaf/core"
import {
  formatDate,
  formatDateTime,
  formatElapsed,
  formatLongDate,
  formatShortDate,
  formatTime,
  recurrenceLabel,
  sortWeekdays,
  weekdayButtonName,
  weekdayName,
} from "./format"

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

describe("formats des autres langues", () => {
  test("suivent la langue", () => {
    expect(formatShortDate("2026-12-14", "de")).toBe("Mo., 14. Dez.")
    expect(formatLongDate("2026-12-14", "ja")).toBe("12月14日月曜日")
    expect(formatTime("09:05", "fi")).toBe("9.05")
    expect(formatTime("14:30", "ar")).toBe("2:30 م")
  })

  test("gardent le calendrier grégorien, sauf en persan", () => {
    expect(formatLongDate("2026-12-14", "th")).toContain("14 ธันวาคม")
    expect(formatLongDate("2026-12-14", "fa")).toContain("آذر")
  })
})

describe("formatElapsed", () => {
  const now = new Date("2026-12-14T12:00:00Z")

  test("prend la plus grande unité", () => {
    expect(formatElapsed("2026-12-14T11:59:30Z", now)).toBe("il y a 30 secondes")
    expect(formatElapsed("2026-12-14T11:57:00Z", now)).toBe("il y a 3 minutes")
    expect(formatElapsed("2026-12-12T12:00:00Z", now, "de")).toBe("vor 2 Tagen")
  })

  test("ne parle pas du futur quand les horloges diffèrent", () => {
    expect(formatElapsed("2026-12-14T12:05:00Z", now)).toBe("il y a 0 seconde")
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

describe("noms des jours et dates datées", () => {
  test("suivent la langue", () => {
    expect(weekdayName(0)).toBe("dimanche")
    expect(weekdayName(6, "de")).toBe("Samstag")
    expect(formatDate("2027-03-03", "de")).toBe("3. März 2027")
  })

  test("never gives two days the same button name, in any language", () => {
    const week = [1, 2, 3, 4, 5, 6, 0] as const
    for (const language of LANGUAGES) {
      const names = week.map((day) => weekdayButtonName(day, language).toLocaleLowerCase(language))
      expect({ language, names: new Set(names).size }).toEqual({ language, names: 7 })
    }
  })

  test("keeps one letter per day where the letters differ", () => {
    expect(weekdayButtonName(1, "ja")).toBe("月")
    expect(weekdayButtonName(1, "es")).toBe("L")
    expect([3, 6].map((day) => weekdayButtonName(day as Weekday, "hu"))).toEqual(["Sze", "Szo"])
    expect(weekdayButtonName(1, "fr")).toBe("lun")
    expect(weekdayButtonName(1, "pt-PT")).toBe("seg")
  })

  test("range les jours selon la région", () => {
    expect(sortWeekdays([0, 4, 1])).toEqual([1, 4, 0])
    expect(sortWeekdays([1, 0, 6], 0)).toEqual([0, 1, 6])
    expect(sortWeekdays([1, 0, 6], 6)).toEqual([6, 0, 1])
  })
})
