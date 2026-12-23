import {
  addDays,
  dayOfMonth,
  daysBetween,
  fromIsoDate,
  type IsoDate,
  isIsoDate,
  MAX_RECURRENCE_INTERVAL,
  type NthWeekday,
  type Recurrence,
  type Weekday,
} from "@tickleaf/core"
import type { GraphRecurrence, GraphRecurrencePattern, GraphRecurrenceRange } from "./graph-types"

const WEEKDAYS: Readonly<Record<string, Weekday>> = {
  sunday: 0,
  monday: 1,
  tuesday: 2,
  wednesday: 3,
  thursday: 4,
  friday: 5,
  saturday: 6,
}

const INDEXES: Readonly<Record<string, NthWeekday["index"]>> = { first: 1, second: 2, third: 3, fourth: 4, last: -1 }

const MONDAY: Weekday = 1
const SUNDAY: Weekday = 0
const MAX_DAYS_COUNTED = 366 * 60

/** Exact unless a reason is given: "month" when the yearly rule names another month than the due date. */
export type ReadRecurrence =
  | { recurrence: Recurrence; approximation: "yearlyMonth" | null }
  | { recurrence: null; approximation: "unreadable" }

const UNREADABLE: ReadRecurrence = { recurrence: null, approximation: "unreadable" }

function readWeekdays(names: readonly string[] | null | undefined): Weekday[] {
  const days = (names ?? []).flatMap((name) => WEEKDAYS[name.toLowerCase()] ?? [])
  return [...new Set(days)].sort((a, b) => a - b)
}

function readInterval(interval: number | null | undefined): number | null {
  const value = interval ?? 1
  return Number.isInteger(value) && value >= 1 && value <= MAX_RECURRENCE_INTERVAL ? value : null
}

function weeklyRule(pattern: GraphRecurrencePattern, interval: number): Recurrence {
  const weekdays = readWeekdays(pattern.daysOfWeek)
  if (weekdays.length === 0) return { unit: "week", interval }
  const weekStart = WEEKDAYS[pattern.firstDayOfWeek?.toLowerCase() ?? ""] ?? SUNDAY
  return { unit: "week", interval, weekdays, ...(weekStart === MONDAY ? {} : { weekStart }) }
}

function namedDay({ dayOfMonth: day }: GraphRecurrencePattern): number | undefined {
  return day && day >= 1 && day <= 31 ? day : undefined
}

function absoluteRule(unit: "month" | "year", pattern: GraphRecurrencePattern, interval: number, due: IsoDate | null) {
  const day = namedDay(pattern)
  const anchored = due !== null && day !== undefined && day !== dayOfMonth(due)
  return { unit, interval, ...(anchored ? { anchorDay: day } : {}) } satisfies Recurrence
}

function relativeRule(unit: "month" | "year", pattern: GraphRecurrencePattern, interval: number): Recurrence | null {
  const weekdays = readWeekdays(pattern.daysOfWeek)
  const index = INDEXES[pattern.index?.toLowerCase() ?? "first"]
  return weekdays.length === 0 || index === undefined ? null : { unit, interval, nth: { index, weekdays } }
}

function readPattern(pattern: GraphRecurrencePattern, due: IsoDate | null): Recurrence | null {
  const interval = readInterval(pattern.interval)
  if (interval === null) return null
  switch (pattern.type?.toLowerCase()) {
    case "daily":
      return { unit: "day", interval }
    case "weekly":
      return weeklyRule(pattern, interval)
    case "absolutemonthly":
      return absoluteRule("month", pattern, interval, due)
    case "absoluteyearly":
      return absoluteRule("year", pattern, interval, due)
    case "relativemonthly":
      return relativeRule("month", pattern, interval)
    case "relativeyearly":
      return relativeRule("year", pattern, interval)
    default:
      return null
  }
}

function lastDayOfMonth(year: number, month: number): number {
  return new Date(year, month + 1, 0).getDate()
}

function isNthDay(date: Date, { index, weekdays }: NthWeekday): boolean {
  const last = lastDayOfMonth(date.getFullYear(), date.getMonth())
  const matches: number[] = []
  for (let day = 1; day <= last; day += 1) {
    const weekday = new Date(date.getFullYear(), date.getMonth(), day).getDay() as Weekday
    if (weekdays.includes(weekday)) matches.push(day)
  }
  return matches.at(index === -1 ? -1 : index - 1) === date.getDate()
}

/** Whether a rule that starts on `start` falls on `date`, a later day. */
function fallsOn(rule: Recurrence, start: IsoDate, date: IsoDate): boolean {
  const from = fromIsoDate(start)
  const day = fromIsoDate(date)
  if (rule.unit === "day") return daysBetween(start, date) % rule.interval === 0
  if (rule.unit === "week") {
    const weekStart = rule.weekStart ?? MONDAY
    const firstWeek = addDays(start, -((from.getDay() - weekStart + 7) % 7))
    const isInWeek = Math.floor(daysBetween(firstWeek, date) / 7) % rule.interval === 0
    return isInWeek && (rule.weekdays ?? [from.getDay()]).includes(day.getDay() as Weekday)
  }
  const months = (day.getFullYear() - from.getFullYear()) * 12 + day.getMonth() - from.getMonth()
  if (months % (rule.unit === "year" ? 12 * rule.interval : rule.interval) !== 0) return false
  if (rule.nth) return isNthDay(day, rule.nth)
  const anchor = rule.anchorDay ?? from.getDate()
  return day.getDate() === Math.min(anchor, lastDayOfMonth(day.getFullYear(), day.getMonth()))
}

function occurrencesBefore(rule: Recurrence, start: IsoDate, due: IsoDate): number {
  if (daysBetween(start, due) > MAX_DAYS_COUNTED) return Number.POSITIVE_INFINITY
  let count = 0
  for (let date = start; date < due; date = addDays(date, 1)) if (fallsOn(rule, start, date)) count += 1
  return count
}

function readEnd(
  rule: Recurrence,
  { pattern = {}, range = {} }: { pattern?: GraphRecurrencePattern; range?: GraphRecurrenceRange },
  due: IsoDate | null,
): Recurrence | null {
  const type = range.type?.toLowerCase() ?? "noend"
  if (type === "noend") return rule
  if (type === "enddate") return isIsoDate(range.endDate) ? { ...rule, until: range.endDate } : null
  const total = range.numberOfOccurrences ?? 0
  if (type !== "numbered" || total < 1) return null
  const start = isIsoDate(range.startDate) ? range.startDate : due
  // The series may start on the last day of a short month: the pattern, not the start date, names the day.
  const counted = { ...rule, anchorDay: namedDay(pattern) }
  const passed = start === null || due === null ? 0 : occurrencesBefore(counted, start, due)
  return { ...rule, remaining: Math.max(1, total - passed) }
}

function namesAnotherMonth(pattern: GraphRecurrencePattern, due: IsoDate | null): boolean {
  const isYearly = pattern.type?.toLowerCase().endsWith("yearly") ?? false
  const month = pattern.month ?? 0
  return isYearly && due !== null && month >= 1 && month <= 12 && Number(due.slice(5, 7)) !== month
}

export function readRecurrence(source: GraphRecurrence, due: IsoDate | null): ReadRecurrence {
  const pattern = source.pattern ?? {}
  const rule = readPattern(pattern, due)
  const recurrence = rule && readEnd(rule, { pattern, range: source.range ?? {} }, due)
  if (!recurrence) return UNREADABLE
  return { recurrence, approximation: namesAnotherMonth(pattern, due) ? "yearlyMonth" : null }
}
