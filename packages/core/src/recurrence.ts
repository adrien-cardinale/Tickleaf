import { addDays, addMonths, dayOfMonth, isWeekend, type Weekday, weekdayOf } from "./dates"
import type { IsoDate } from "./types"

export const RECURRENCE_UNITS = ["day", "weekday", "week", "month", "year"] as const

export type RecurrenceUnit = (typeof RECURRENCE_UNITS)[number]

/** "First Monday", "last weekday": -1 is the last one. Several weekdays mean any of them. */
export type NthWeekday = { index: 1 | 2 | 3 | 4 | -1; weekdays: Weekday[] }

export type RecurrenceRule = {
  unit: RecurrenceUnit
  interval: number
  /** Unit "week" only, sorted. Absent: the weekday of the due date. */
  weekdays?: Weekday[]
  /** Unit "week" only: first day of the week when counting intervals. Absent: Monday. */
  weekStart?: Weekday
  /** Units "month" and "year" only. */
  nth?: NthWeekday
  /** Last possible due date, included. */
  until?: IsoDate
  /** Occurrences left, the current one included. */
  remaining?: number
}

export type Recurrence = RecurrenceRule & { anchorDay?: number }

export const MAX_RECURRENCE_INTERVAL = 999

const MONDAY: Weekday = 1

const EVERY_WEEKDAY: readonly Weekday[] = [0, 1, 2, 3, 4, 5, 6]

function sortedWeekdays(weekdays: readonly Weekday[]): Weekday[] {
  return EVERY_WEEKDAY.filter((weekday) => weekdays.includes(weekday))
}

function repeatsByMonth({ unit }: RecurrenceRule): boolean {
  return unit === "month" || unit === "year"
}

function monthsPerStep({ unit, interval }: RecurrenceRule): number {
  return unit === "year" ? 12 * interval : interval
}

function startOfWeek(date: IsoDate, weekStart: Weekday): IsoDate {
  return addDays(date, -((weekdayOf(date) - weekStart + 7) % 7))
}

function nthWeekdayOfMonth(date: IsoDate, { index, weekdays }: NthWeekday): IsoDate {
  const step = index === -1 ? -1 : 1
  let day = index === -1 ? addMonths(date, 0, 31) : addMonths(date, 0, 1)
  for (let missing = Math.abs(index); ; day = addDays(day, step)) {
    if (weekdays.includes(weekdayOf(day))) missing -= 1
    if (missing === 0) return day
  }
}

function* workdaysAfter(base: IsoDate, interval: number): Generator<IsoDate> {
  for (let date = base, count = 0; ; ) {
    date = addDays(date, 1)
    if (isWeekend(date)) continue
    count += 1
    if (count % interval === 0) yield date
  }
}

function* chosenWeekdaysAfter(base: IsoDate, rule: RecurrenceRule, weekdays: readonly Weekday[]): Generator<IsoDate> {
  const weekStart = rule.weekStart ?? MONDAY
  for (let week = startOfWeek(base, weekStart); ; week = addDays(week, 7 * rule.interval)) {
    for (let offset = 0; offset < 7; offset += 1) {
      const date = addDays(week, offset)
      if (date > base && weekdays.includes(weekdayOf(date))) yield date
    }
  }
}

function* nthWeekdaysAfter(base: IsoDate, rule: RecurrenceRule, nth: NthWeekday): Generator<IsoDate> {
  const firstOfMonth = addMonths(base, 0, 1)
  for (let step = 0; ; step += 1) {
    const date = nthWeekdayOfMonth(addMonths(firstOfMonth, monthsPerStep(rule) * step), nth)
    if (date > base) yield date
  }
}

function shift(base: IsoDate, recurrence: Recurrence, steps: number): IsoDate {
  if (repeatsByMonth(recurrence)) return addMonths(base, monthsPerStep(recurrence) * steps, recurrence.anchorDay)
  return addDays(base, (recurrence.unit === "week" ? 7 : 1) * recurrence.interval * steps)
}

function* stepsAfter(base: IsoDate, recurrence: Recurrence): Generator<IsoDate> {
  for (let steps = 1; ; steps += 1) yield shift(base, recurrence, steps)
}

/** Every date of the rule after base, in order and without end: until and remaining are not looked at. */
function datesAfter(base: IsoDate, recurrence: Recurrence): Generator<IsoDate> {
  const { unit, interval, weekdays, nth } = recurrence
  if (unit === "weekday") return workdaysAfter(base, interval)
  if (unit === "week" && weekdays?.length) return chosenWeekdaysAfter(base, recurrence, weekdays)
  if (repeatsByMonth(recurrence) && nth?.weekdays.length) return nthWeekdaysAfter(base, recurrence, nth)
  return stepsAfter(base, recurrence)
}

/** The rule alone, without the state of the series: only the fields that its unit uses, weekdays sorted. */
export function recurrenceRule(recurrence: Recurrence): RecurrenceRule {
  const { unit, interval, weekdays, weekStart, nth, until, remaining } = recurrence
  const rule: RecurrenceRule = { unit, interval }
  if (unit === "week" && weekdays?.length) {
    rule.weekdays = sortedWeekdays(weekdays)
    if (weekStart !== undefined) rule.weekStart = weekStart
  }
  if (repeatsByMonth(recurrence) && nth?.weekdays.length) {
    rule.nth = { index: nth.index, weekdays: sortedWeekdays(nth.weekdays) }
  }
  if (until !== undefined) rule.until = until
  if (remaining !== undefined) rule.remaining = remaining
  return rule
}

function cadenceKey(recurrence: Recurrence): string {
  const { unit, interval, weekdays, weekStart, nth } = recurrenceRule(recurrence)
  const countsWeeks = weekdays !== undefined && interval > 1
  return JSON.stringify([unit, interval, weekdays, countsWeeks && (weekStart ?? MONDAY), nth?.index, nth?.weekdays])
}

/** Same dates, whatever the end of the series. */
export function isSameCadence(a: Recurrence, b: Recurrence): boolean {
  return cadenceKey(a) === cadenceKey(b)
}

export function isSameRule(a: Recurrence, b: Recurrence): boolean {
  return isSameCadence(a, b) && a.until === b.until && a.remaining === b.remaining
}

function anchoredAfter(base: IsoDate, recurrence: Recurrence, next: IsoDate): Recurrence {
  const rule = recurrenceRule(recurrence)
  if (!repeatsByMonth(rule) || rule.nth !== undefined) return rule
  const anchorDay = recurrence.anchorDay ?? dayOfMonth(base)
  return dayOfMonth(next) < anchorDay ? { ...rule, anchorDay } : rule
}

export type Repetition = { due: IsoDate; recurrence: Recurrence }

/**
 * The occurrence that follows due and comes after today, or null when the series is over.
 * Missed occurrences are skipped, and they count among the remaining ones.
 */
export function nextRepetition(due: IsoDate | null, recurrence: Recurrence, today: IsoDate): Repetition | null {
  const base = due ?? today
  const { until, remaining } = recurrence
  let passed = 0
  for (const next of datesAfter(base, recurrence)) {
    passed += 1
    if (until !== undefined && next > until) return null
    if (remaining !== undefined && passed >= remaining) return null
    if (next <= today) continue
    const following = anchoredAfter(base, recurrence, next)
    return {
      due: next,
      recurrence: remaining === undefined ? following : { ...following, remaining: remaining - passed },
    }
  }
  return null
}

export function nextOccurrence(due: IsoDate | null, recurrence: Recurrence, today: IsoDate): IsoDate | null {
  return nextRepetition(due, recurrence, today)?.due ?? null
}

function isNamedDay(date: IsoDate, { unit, weekdays, nth }: RecurrenceRule): boolean {
  if (unit === "weekday") return !isWeekend(date)
  if (weekdays !== undefined) return weekdays.includes(weekdayOf(date))
  return nth === undefined || date === nthWeekdayOfMonth(date, nth)
}

/** The first date of a new series: from itself, unless the rule names other days. */
export function firstOccurrence(from: IsoDate, recurrence: RecurrenceRule): IsoDate {
  const rule = { ...recurrenceRule(recurrence), interval: 1 }
  if (isNamedDay(from, rule)) return from
  const [next = from] = datesAfter(from, rule)
  return next
}

type Dated = { due: IsoDate | null; recurrence: Recurrence | null }

/** The due date of a task that takes the rule: a new cadence moves it to the first day that the rule names. */
export function dueForRule(task: Dated, rule: RecurrenceRule, today: IsoDate): IsoDate {
  if (task.due === null) return firstOccurrence(today, rule)
  const keepsCadence = task.recurrence !== null && isSameCadence(task.recurrence, rule)
  return keepsCadence ? task.due : firstOccurrence(task.due, rule)
}
