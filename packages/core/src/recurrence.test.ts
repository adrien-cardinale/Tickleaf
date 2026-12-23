import { describe, expect, test } from "bun:test"
import {
  dueForRule,
  firstOccurrence,
  isSameCadence,
  isSameRule,
  nextOccurrence,
  nextRepetition,
  type Recurrence,
  type Repetition,
  recurrenceRule,
} from "./recurrence"

const FRIDAY = "2026-10-16"

function continued(due: string | null, recurrence: Recurrence, today: string): Repetition {
  const next = nextRepetition(due, recurrence, today)
  if (next === null) throw new Error("La série est finie")
  return next
}

function completedOnTime(due: string, recurrence: Recurrence, times: number): string[] {
  const dates: string[] = []
  let current: Repetition | null = { due, recurrence }
  for (let count = 0; count < times && current !== null; count += 1) {
    current = nextRepetition(current.due, current.recurrence, current.due)
    if (current !== null) dates.push(current.due)
  }
  return dates
}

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
    const clamped = continued("2026-01-31", monthly, "2026-01-31")
    expect(clamped).toEqual({ due: "2026-02-28", recurrence: { ...monthly, anchorDay: 31 } })
    expect(nextRepetition(clamped.due, clamped.recurrence, clamped.due)).toEqual({
      due: "2026-03-31",
      recurrence: monthly,
    })
    expect(continued("2026-02-28", monthly, "2026-02-28").recurrence).toEqual(monthly)
  })

  test("anchors on today without a due date", () => {
    expect(continued(null, { unit: "month", interval: 1 }, "2026-01-31").recurrence.anchorDay).toBe(31)
  })

  test("records no anchor day for other units", () => {
    expect(continued("2026-01-31", { unit: "day", interval: 1 }, "2026-01-31").recurrence).toEqual({
      unit: "day",
      interval: 1,
    })
  })

  test("gives the same date as nextOccurrence", () => {
    const recurrence: Recurrence = { unit: "month", interval: 1, anchorDay: 31 }
    expect(nextOccurrence("2026-02-28", recurrence, "2026-04-02")).toBe("2026-04-30")
    expect(continued("2026-02-28", recurrence, "2026-04-02").due).toBe("2026-04-30")
  })
})

describe("plusieurs jours de la semaine", () => {
  const mondayAndThursday: Recurrence = { unit: "week", interval: 1, weekdays: [1, 4] }

  test("passe d’un jour choisi au suivant", () => {
    expect(completedOnTime("2026-10-19", mondayAndThursday, 4)).toEqual([
      "2026-10-22",
      "2026-10-26",
      "2026-10-29",
      "2026-11-02",
    ])
  })

  test("saute les occurrences manquées", () => {
    expect(nextOccurrence("2026-10-05", mondayAndThursday, FRIDAY)).toBe("2026-10-19")
  })

  test("compte les semaines depuis le premier jour de la semaine", () => {
    const saturdayAndSunday: Recurrence = { unit: "week", interval: 2, weekdays: [6, 0] }
    expect(completedOnTime("2026-10-17", saturdayAndSunday, 3)).toEqual(["2026-10-18", "2026-10-31", "2026-11-01"])
    expect(completedOnTime("2026-10-17", { ...saturdayAndSunday, weekStart: 0 }, 3)).toEqual([
      "2026-10-25",
      "2026-10-31",
      "2026-11-08",
    ])
  })
})

describe("énième jour du mois", () => {
  test("trouve le dernier jour ouvré de chaque mois", () => {
    const lastWorkday: Recurrence = { unit: "month", interval: 1, nth: { index: -1, weekdays: [1, 2, 3, 4, 5] } }
    expect(completedOnTime("2026-10-30", lastWorkday, 3)).toEqual(["2026-11-30", "2026-12-31", "2027-01-29"])
  })

  test("trouve le deuxième mardi, tous les trois mois", () => {
    const secondTuesday: Recurrence = { unit: "month", interval: 3, nth: { index: 2, weekdays: [2] } }
    expect(completedOnTime("2026-10-13", secondTuesday, 2)).toEqual(["2027-01-12", "2027-04-13"])
  })

  test("garde le mois de l’échéance chaque année", () => {
    const firstMonday: Recurrence = { unit: "year", interval: 1, nth: { index: 1, weekdays: [1] } }
    expect(completedOnTime("2026-09-07", firstMonday, 2)).toEqual(["2027-09-06", "2028-09-04"])
  })

  test("ne garde pas d’ancre", () => {
    const lastDay: Recurrence = { unit: "month", interval: 1, nth: { index: -1, weekdays: [0, 1, 2, 3, 4, 5, 6] } }
    expect(continued("2026-01-31", lastDay, "2026-01-31")).toEqual({ due: "2026-02-28", recurrence: lastDay })
  })
})

describe("fin de la série", () => {
  test("s’arrête après la date de fin, incluse", () => {
    const daily: Recurrence = { unit: "day", interval: 1, until: "2026-10-18" }
    expect(completedOnTime(FRIDAY, daily, 9)).toEqual(["2026-10-17", "2026-10-18"])
    expect(nextOccurrence(FRIDAY, daily, "2026-10-18")).toBeNull()
  })

  test("décompte les occurrences, la dernière comprise", () => {
    const daily: Recurrence = { unit: "day", interval: 1, remaining: 3 }
    expect(continued(FRIDAY, daily, FRIDAY)).toEqual({ due: "2026-10-17", recurrence: { ...daily, remaining: 2 } })
    expect(completedOnTime(FRIDAY, daily, 9)).toEqual(["2026-10-17", "2026-10-18"])
    expect(nextRepetition(FRIDAY, { ...daily, remaining: 1 }, FRIDAY)).toBeNull()
  })

  test("compte les occurrences manquées", () => {
    const daily: Recurrence = { unit: "day", interval: 1, remaining: 5 }
    expect(continued("2026-10-14", daily, FRIDAY)).toMatchObject({ due: "2026-10-17", recurrence: { remaining: 2 } })
    expect(nextRepetition("2026-10-10", daily, FRIDAY)).toBeNull()
  })

  test("garde le jour d’origine d’un mois court", () => {
    const rent: Recurrence = { unit: "month", interval: 1, remaining: 3 }
    expect(continued("2026-01-31", rent, "2026-01-31").recurrence).toEqual({ ...rent, remaining: 2, anchorDay: 31 })
    expect(completedOnTime("2026-01-31", rent, 9)).toEqual(["2026-02-28", "2026-03-31"])
  })
})

describe("règles", () => {
  test("retire l’état de la série et les champs d’une autre unité", () => {
    expect(recurrenceRule({ unit: "month", interval: 1, anchorDay: 31, weekdays: [1], weekStart: 0 })).toEqual({
      unit: "month",
      interval: 1,
    })
    expect(recurrenceRule({ unit: "week", interval: 1, weekdays: [4, 1, 4], weekStart: 0, until: FRIDAY })).toEqual({
      unit: "week",
      interval: 1,
      weekdays: [1, 4],
      weekStart: 0,
      until: FRIDAY,
    })
  })

  test("compare les règles sans tenir compte de l’ordre des jours", () => {
    const rule: Recurrence = { unit: "week", interval: 1, weekdays: [1, 4] }
    expect(isSameRule(rule, { ...rule, weekdays: [4, 1], weekStart: 1 })).toBe(true)
    expect(isSameRule(rule, { ...rule, weekdays: [1, 5] })).toBe(false)
    expect(isSameRule(rule, { ...rule, until: FRIDAY })).toBe(false)
    expect(isSameRule(rule, { ...rule, remaining: 3 })).toBe(false)
    expect(isSameCadence(rule, { ...rule, remaining: 3 })).toBe(true)
    expect(isSameCadence({ ...rule, interval: 2 }, { ...rule, interval: 2, weekStart: 0 })).toBe(false)
    const nth: Recurrence = { unit: "month", interval: 1, nth: { index: 1, weekdays: [1] } }
    expect(isSameRule(nth, { ...nth, nth: { index: -1, weekdays: [1] } })).toBe(false)
  })

  test("commence au premier jour nommé", () => {
    expect(firstOccurrence(FRIDAY, { unit: "week", interval: 2, weekdays: [1, 4] })).toBe("2026-10-19")
    expect(firstOccurrence(FRIDAY, { unit: "month", interval: 3, nth: { index: 1, weekdays: [1] } })).toBe("2026-11-02")
    expect(firstOccurrence("2026-10-01", { unit: "year", interval: 1, nth: { index: 1, weekdays: [1] } })).toBe(
      "2026-10-05",
    )
    expect(firstOccurrence("2026-10-17", { unit: "weekday", interval: 1 })).toBe("2026-10-19")
    expect(firstOccurrence("2026-10-17", { unit: "week", interval: 1 })).toBe("2026-10-17")
  })

  test("déplace l’échéance seulement quand la cadence change", () => {
    const mondays: Recurrence = { unit: "week", interval: 1, weekdays: [1] }
    expect(dueForRule({ due: null, recurrence: null }, mondays, FRIDAY)).toBe("2026-10-19")
    expect(dueForRule({ due: "2026-10-21", recurrence: null }, mondays, FRIDAY)).toBe("2026-10-26")
    expect(dueForRule({ due: "2026-10-21", recurrence: mondays }, { ...mondays, remaining: 3 }, FRIDAY)).toBe(
      "2026-10-21",
    )
  })
})
