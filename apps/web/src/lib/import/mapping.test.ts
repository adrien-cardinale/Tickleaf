import { describe, expect, test } from "bun:test"
import { readDay, readInstant } from "./graph-dates"
import type { GraphRecurrence, GraphRecurrenceRange, GraphTask } from "./graph-types"
import { readRecurrence } from "./map-recurrence"
import { mapLink, mapStep, mapTask } from "./map-task"
import { resolveTimeZone } from "./time-zones"
import { WINDOWS_ZONES } from "./windows-zones"

const CONTEXT = { importedAt: "2026-06-01T00:00:00.000Z", localZone: "Europe/Zurich" }
const ZURICH = "Europe/Zurich"

function utc(dateTime: string) {
  return { dateTime, timeZone: "UTC" }
}

describe("fuseaux horaires", () => {
  test.each([
    ["W. Europe Standard Time", "Europe/Berlin"],
    ["romance standard time", "Europe/Paris"],
    ["Pacific Standard Time", "America/Los_Angeles"],
    ["Asia/Tokyo", "Asia/Tokyo"],
    ["UTC", "UTC"],
    ["tzone://Microsoft/Utc", "UTC"],
    ["", "UTC"],
    [null, "UTC"],
    ["Lune Standard Time", null],
  ])("lit %p", (name, zone) => {
    expect(resolveTimeZone(name)).toBe(zone)
  })

  test("chaque nom de Windows mène à un fuseau que le navigateur connaît", () => {
    for (const zone of Object.values(WINDOWS_ZONES)) {
      expect(() => new Intl.DateTimeFormat("fr", { timeZone: zone })).not.toThrow()
    }
  })
})

describe("échéances", () => {
  test.each([
    ["minuit UTC", utc("2026-04-15T00:00:00.0000000"), "2026-04-15"],
    ["minuit local d'été donné en UTC", utc("2026-04-14T22:00:00.0000000"), "2026-04-15"],
    ["minuit local d'hiver donné en UTC", utc("2026-01-14T23:00:00.0000000"), "2026-01-15"],
    ["heure locale de Windows", { dateTime: "2026-04-15T00:00:00", timeZone: "Tokyo Standard Time" }, "2026-04-15"],
    ["veille du passage à l'heure d'été", utc("2026-03-28T23:00:00"), "2026-03-29"],
    ["jour bissextile", utc("2028-02-28T23:00:00"), "2028-02-29"],
  ])("%s", (_, value, date) => {
    expect(readDay(value, ZURICH)).toEqual({ date, guessed: false })
  })

  test.each([
    ["Los Angeles", "2026-04-15T07:00:00", "2026-04-15"],
    ["Hawaï", "2026-04-15T10:00:00", "2026-04-15"],
    ["Tokyo", "2026-04-14T15:00:00", "2026-04-15"],
    ["Auckland", "2026-04-14T12:00:00", "2026-04-15"],
    ["Calcutta", "2026-04-14T18:30:00", "2026-04-15"],
  ])("devine le jour d'une échéance fixée à %s, et le dit", (_, dateTime, date) => {
    expect(readDay(utc(dateTime), ZURICH)).toEqual({ date, guessed: true })
  })

  test("ne prend pas l'an 1 ni un texte pour une date", () => {
    for (const dateTime of ["0001-01-01T00:00:00", "demain", "2026-02-30T00:00:00", ""]) {
      expect(readDay(utc(dateTime), ZURICH)).toBeNull()
    }
  })

  test("lit un instant dans son fuseau", () => {
    const value = { dateTime: "2026-07-01T09:30:15.5000000", timeZone: "Romance Standard Time" }
    expect(readInstant(value)?.instant.toISOString()).toBe("2026-07-01T07:30:15.500Z")
  })
})

describe("répétitions", () => {
  const pattern = (fields: GraphRecurrence["pattern"], range: GraphRecurrenceRange = { type: "noEnd" }) => ({
    pattern: {
      interval: 1,
      month: 0,
      dayOfMonth: 0,
      daysOfWeek: [],
      firstDayOfWeek: "sunday",
      index: "first",
      ...fields,
    },
    range,
  })
  const DUE = "2026-03-10"

  test.each([
    ["tous les trois jours", pattern({ type: "daily", interval: 3 }), { unit: "day", interval: 3 }],
    [
      "du lundi au vendredi",
      pattern({ type: "weekly", daysOfWeek: ["monday", "tuesday", "wednesday", "thursday", "friday"] }),
      { unit: "week", interval: 1, weekdays: [1, 2, 3, 4, 5], weekStart: 0 },
    ],
    [
      "semaine qui commence lundi",
      pattern({ type: "weekly", interval: 2, daysOfWeek: ["sunday"], firstDayOfWeek: "monday" }),
      { unit: "week", interval: 2, weekdays: [0] },
    ],
    ["le même jour du mois", pattern({ type: "absoluteMonthly", dayOfMonth: 10 }), { unit: "month", interval: 1 }],
    ["le 31", pattern({ type: "absoluteMonthly", dayOfMonth: 31 }), { unit: "month", interval: 1, anchorDay: 31 }],
    [
      "le dernier vendredi",
      pattern({ type: "relativeMonthly", index: "last", daysOfWeek: ["friday"] }),
      { unit: "month", interval: 1, nth: { index: -1, weekdays: [5] } },
    ],
    ["chaque année", pattern({ type: "absoluteYearly", dayOfMonth: 10, month: 3 }), { unit: "year", interval: 1 }],
    [
      "le deuxième mardi de mars",
      pattern({ type: "relativeYearly", index: "second", daysOfWeek: ["tuesday"], month: 3 }),
      { unit: "year", interval: 1, nth: { index: 2, weekdays: [2] } },
    ],
    [
      "jusqu'à une date",
      pattern({ type: "daily" }, { type: "endDate", startDate: DUE, endDate: "2026-04-01" }),
      { unit: "day", interval: 1, until: "2026-04-01" },
    ],
    [
      "dix fois, dont deux passées",
      pattern({ type: "daily" }, { type: "numbered", startDate: "2026-03-08", numberOfOccurrences: 10 }),
      { unit: "day", interval: 1, remaining: 8 },
    ],
  ])("%s", (_, source, recurrence) => {
    expect(readRecurrence(source, DUE)).toEqual({ recurrence, approximation: null } as never)
  })

  test("compte les fins de mois depuis le jour nommé, même si la série commence un mois court", () => {
    const source = pattern(
      { type: "absoluteMonthly", dayOfMonth: 31 },
      { type: "numbered", startDate: "2026-02-28", numberOfOccurrences: 10 },
    )
    // Déjà passées : 28 février, 31 mars, 30 avril.
    expect(readRecurrence(source, "2026-05-31").recurrence).toEqual({ unit: "month", interval: 1, remaining: 7 })
    expect(readRecurrence(source, "2026-04-30").recurrence).toEqual({
      unit: "month",
      interval: 1,
      anchorDay: 31,
      remaining: 8,
    })
  })

  test("dit quand la règle est inconnue ou vise un autre mois", () => {
    expect(readRecurrence(pattern({ type: "hourly" }), DUE)).toEqual({ recurrence: null, approximation: "unreadable" })
    const otherMonth = pattern({ type: "absoluteYearly", dayOfMonth: 10, month: 5 })
    expect(readRecurrence(otherMonth, DUE).approximation).toBe("yearlyMonth")
  })
})

describe("tâches", () => {
  const task = (fields: Partial<GraphTask>) =>
    mapTask({ id: "t", title: "x", status: "notStarted", ...fields }, "L", CONTEXT)

  test("garde un rappel éteint dans la source sans le faire sonner", () => {
    const { values, fields } = task({ isReminderOn: false, reminderDateTime: utc("2026-03-10T08:00:00") })
    expect(values.reminderAt).toBeNull()
    expect(values.source.extra?.reminderDateTime).toBe("2026-03-10T08:00:00 UTC")
    expect(fields).toContainEqual(expect.objectContaining({ field: "reminderDateTime", outcome: "lost" }))
  })

  test("remplace une date d'achèvement absente par la dernière modification", () => {
    const { values } = task({ status: "completed", lastModifiedDateTime: "2026-02-03T04:05:06Z" })
    expect(values.completedAt).toBe("2026-02-03T04:05:06.000Z")
  })

  test("supporte des champs nuls ou absents", () => {
    const { values } = mapTask({ id: "t", title: null, body: null, categories: null } as never, "L", CONTEXT)
    expect(values).toMatchObject({ title: "", description: "", labels: [], links: [], due: null, completedAt: null })
  })

  test("convertit une étape cochée sans date", () => {
    const parent = { id: "t", title: "x", lastModifiedDateTime: "2026-02-03T04:05:06Z" }
    const { values } = mapStep({ id: "s", displayName: "é", isChecked: true }, parent, CONTEXT)
    expect(values).toMatchObject({ title: "é", completedAt: "2026-02-03T04:05:06.000Z" })
  })

  test("retire les adresses de lien dangereuses", () => {
    for (const webUrl of ["javascript:alert(1)", " JaVa\tScript:alert(1)", "data:text/html,x", "file:///etc/passwd"]) {
      const { values, fields } = mapLink({ id: "l", webUrl, displayName: "d" })
      expect(values).toEqual({ url: "", title: "d", app: "" })
      expect(fields[0]).toMatchObject({ outcome: "lost", reason: "linkUnsafe" })
    }
    expect(mapLink({ id: "l", webUrl: "ms-outlook://mail/1" }).values.url).toBe("ms-outlook://mail/1")
  })
})
