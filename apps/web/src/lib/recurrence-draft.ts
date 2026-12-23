import {
  addDays,
  dayOfMonth,
  type IsoDate,
  isIsoDate,
  MAX_RECURRENCE_INTERVAL,
  type NthWeekday,
  nextOccurrence,
  type Recurrence,
  type RecurrenceRule,
  type RecurrenceUnit,
  recurrenceRule,
  type Weekday,
  weekdayOf,
} from "@tickleaf/core"
import { weekStartsOn } from "@/lib/i18n/locale"

export type RecurrenceEnd = "never" | "on" | "after"

/** What the custom repeat form holds while it is being filled in; the numbers stay as typed. */
export type RecurrenceDraft = {
  unit: RecurrenceUnit
  interval: string
  weekdays: Weekday[]
  weekStart?: Weekday
  usesNth: boolean
  nth: NthWeekday
  end: RecurrenceEnd
  until: string
  remaining: string
}

const DEFAULT_REMAINING = "10"

function nthOfDate(date: IsoDate): NthWeekday {
  const isLast = dayOfMonth(addDays(date, 7)) < dayOfMonth(date)
  const index = isLast ? -1 : (Math.ceil(dayOfMonth(date) / 7) as NthWeekday["index"])
  return { index, weekdays: [weekdayOf(date)] }
}

function endOf({ until, remaining }: RecurrenceRule): RecurrenceEnd {
  if (until !== undefined) return "on"
  return remaining === undefined ? "never" : "after"
}

const MONDAY = 1

/** A rule without a week start counts from Monday; a rule made here counts the weeks of the region. */
function weekStartOf(recurrence: Recurrence | null, regional: Weekday): Weekday | undefined {
  if (recurrence?.unit === "week") return recurrence.weekStart
  return regional === MONDAY ? undefined : regional
}

export function draftFromRule(
  recurrence: Recurrence | null,
  date: IsoDate,
  regionalWeekStart: Weekday = weekStartsOn(),
): RecurrenceDraft {
  const rule = recurrenceRule(recurrence ?? { unit: "week", interval: 1 })
  return {
    unit: rule.unit,
    interval: String(rule.interval),
    weekdays: rule.weekdays ?? [weekdayOf(date)],
    weekStart: weekStartOf(recurrence, regionalWeekStart),
    usesNth: rule.nth !== undefined,
    nth: rule.nth ?? nthOfDate(date),
    end: endOf(rule),
    until: rule.until ?? "",
    remaining: rule.remaining === undefined ? DEFAULT_REMAINING : String(rule.remaining),
  }
}

function countIn(text: string, max: number): number | null {
  const value = Number(text)
  return Number.isInteger(value) && value >= 1 && value <= max ? value : null
}

function endFields(draft: RecurrenceDraft, date: IsoDate): Pick<RecurrenceRule, "until" | "remaining"> | null {
  if (draft.end === "never") return {}
  if (draft.end === "on") return isIsoDate(draft.until) && draft.until >= date ? { until: draft.until } : null
  const remaining = countIn(draft.remaining, MAX_RECURRENCE_INTERVAL)
  return remaining === null ? null : { remaining }
}

/** The rule of the form, or null while a field is missing or wrong. */
export function ruleFromDraft(draft: RecurrenceDraft, date: IsoDate): RecurrenceRule | null {
  const interval = countIn(draft.interval, MAX_RECURRENCE_INTERVAL)
  const end = endFields(draft, date)
  if (interval === null || end === null) return null
  if (draft.unit === "week" && draft.weekdays.length === 0) return null
  return recurrenceRule({
    unit: draft.unit,
    interval,
    weekdays: draft.weekdays,
    weekStart: draft.weekStart,
    nth: draft.usesNth ? draft.nth : undefined,
    ...end,
  })
}

/** The first dates of the series, starting with first. */
export function previewDates(first: IsoDate, rule: RecurrenceRule, count: number): IsoDate[] {
  const dates = [first]
  while (dates.length < count) {
    const next = nextOccurrence(first, rule, dates[dates.length - 1] ?? first)
    if (next === null) break
    dates.push(next)
  }
  return dates
}
