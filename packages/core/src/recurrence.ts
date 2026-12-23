import { addDays, addMonths, dayOfMonth, isWeekend } from "./dates"
import type { IsoDate } from "./types"

export const RECURRENCE_UNITS = ["day", "weekday", "week", "month", "year"] as const

export type RecurrenceUnit = (typeof RECURRENCE_UNITS)[number]

export type RecurrenceRule = { unit: RecurrenceUnit; interval: number }

export type Recurrence = RecurrenceRule & { anchorDay?: number }

export const MAX_RECURRENCE_INTERVAL = 999

function addWeekdays(value: IsoDate, count: number): IsoDate {
  let date = value
  for (let added = 0; added < count; ) {
    date = addDays(date, 1)
    if (!isWeekend(date)) added += 1
  }
  return date
}

function shift(base: IsoDate, recurrence: Recurrence, steps: number): IsoDate {
  const count = recurrence.interval * steps
  switch (recurrence.unit) {
    case "day":
      return addDays(base, count)
    case "weekday":
      return addWeekdays(base, count)
    case "week":
      return addDays(base, 7 * count)
    case "month":
      return addMonths(base, count, recurrence.anchorDay)
    case "year":
      return addMonths(base, 12 * count, recurrence.anchorDay)
  }
}

export function recurrenceRule({ unit, interval }: Recurrence): RecurrenceRule {
  return { unit, interval }
}

export function isSameRule(a: Recurrence, b: Recurrence): boolean {
  return a.unit === b.unit && a.interval === b.interval
}

function anchoredAfter(base: IsoDate, recurrence: Recurrence, next: IsoDate): Recurrence {
  const rule = recurrenceRule(recurrence)
  if (rule.unit !== "month" && rule.unit !== "year") return rule
  const anchorDay = recurrence.anchorDay ?? dayOfMonth(base)
  return dayOfMonth(next) < anchorDay ? { ...rule, anchorDay } : rule
}

export function nextOccurrence(due: IsoDate | null, recurrence: Recurrence, today: IsoDate): IsoDate {
  const base = due ?? today
  let steps = 1
  let next = shift(base, recurrence, steps)
  while (next <= today) {
    steps += 1
    next = shift(base, recurrence, steps)
  }
  return next
}

export type Repetition = { due: IsoDate; recurrence: Recurrence }

export function nextRepetition(due: IsoDate | null, recurrence: Recurrence, today: IsoDate): Repetition {
  const next = nextOccurrence(due, recurrence, today)
  return { due: next, recurrence: anchoredAfter(due ?? today, recurrence, next) }
}
