import {
  addDays,
  type DatedTask,
  fromIsoDate,
  type IsoDate,
  type Language,
  localDueTime,
  type NthWeekday,
  type Place,
  type Recurrence,
  recurrenceRule,
  type Task,
  type Weekday,
} from "@tickleaf/core"
import { format, type Locale } from "date-fns"
import { enUS, fr } from "date-fns/locale"
import { activeLanguage, LOCALE_TAGS } from "@/lib/i18n/locale"
import { labels } from "@/lib/labels"

export const DATE_LOCALES: Record<Language, Locale> = { fr, en: enUS }

const DATE_PATTERNS: Record<Language, { long: string; short: string; dateTime: string }> = {
  fr: { long: "EEEE d MMMM", short: "EEE d MMM", dateTime: "EEE d MMM HH:mm" },
  en: { long: "EEEE, MMMM d", short: "EEE, MMM d", dateTime: "EEE, MMM d, HH:mm" },
}

function formatIn(date: Date, pattern: "long" | "short" | "dateTime", language: Language): string {
  return format(date, DATE_PATTERNS[language][pattern], { locale: DATE_LOCALES[language] })
}

export function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

export function formatLongDate(value: IsoDate, language: Language = activeLanguage): string {
  return formatIn(fromIsoDate(value), "long", language)
}

export function formatShortDate(value: IsoDate, language: Language = activeLanguage): string {
  return formatIn(fromIsoDate(value), "short", language)
}

export function formatTimestamp(timestamp: string, language: Language = activeLanguage): string {
  return formatIn(new Date(timestamp), "short", language)
}

export function formatDateTime(timestamp: string, language: Language = activeLanguage): string {
  return formatIn(new Date(timestamp), "dateTime", language)
}

export function formatDate(value: IsoDate, language: Language = activeLanguage): string {
  return format(fromIsoDate(value), "PP", { locale: DATE_LOCALES[language] })
}

export function weekdayName(weekday: Weekday, width: "wide" | "narrow" = "wide"): string {
  return DATE_LOCALES[activeLanguage].localize.day(weekday, { width })
}

export function sortFromMonday(weekdays: readonly Weekday[]): Weekday[] {
  return [...weekdays].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7))
}

export function joinWords(words: readonly string[]): string {
  return new Intl.ListFormat(LOCALE_TAGS[activeLanguage], { type: "conjunction" }).format(words)
}

function weekdayNames(weekdays: readonly Weekday[]): string {
  return joinWords(sortFromMonday(weekdays).map((weekday) => weekdayName(weekday)))
}

const WORKDAYS_KEY = "12345"
const WEEKEND_KEY = "06"

function weekdaysKey(weekdays: readonly Weekday[]): string {
  return [...weekdays].sort().join("")
}

function weekdaysLabel(interval: number, weekdays: readonly Weekday[]): string {
  if (interval === 1 && weekdaysKey(weekdays) === WORKDAYS_KEY) return labels.recurrence.weekday(1)
  return labels.recurrence.onWeekdays(interval, weekdayNames(weekdays))
}

/** "Friday", "weekday", "weekend day" or "day": what an nth rule counts. */
export function nthDayName(weekdays: readonly Weekday[]): string {
  if (weekdays.length === 7) return labels.recurrence.anyDay
  const key = weekdaysKey(weekdays)
  if (key === WORKDAYS_KEY) return labels.recurrence.workday
  if (key === WEEKEND_KEY) return labels.recurrence.weekendDay
  return weekdayNames(weekdays)
}

function nthLabel(every: string, unit: Recurrence["unit"], nth: NthWeekday, due: IsoDate | null): string {
  const day = labels.recurrence.nth(nth.index, nthDayName(nth.weekdays))
  if (unit === "month" || due === null) return labels.recurrence.onDay(every, day)
  const month = DATE_LOCALES[activeLanguage].localize.month((Number(due.slice(5, 7)) - 1) as 0, { width: "wide" })
  return labels.recurrence.onDayOfMonth(every, day, month)
}

/** The due date tells the month of a yearly rule such as "the first Monday of September". */
export function recurrenceLabel(recurrence: Recurrence, due: IsoDate | null = null): string {
  const { unit, interval, weekdays, nth, until, remaining } = recurrenceRule(recurrence)
  const every = labels.recurrence[unit](interval)
  let label = every
  if (weekdays !== undefined) label = weekdaysLabel(interval, weekdays)
  if (nth !== undefined) label = nthLabel(every, unit, nth, due)
  if (until !== undefined) label = labels.recurrence.until(label, formatDate(until))
  if (remaining !== undefined) label = labels.recurrence.remaining(label, remaining)
  return label
}

export function placeLabel(place: Place): string {
  return place.label === "" ? labels.places.coordinates(place.latitude, place.longitude) : place.label
}

export function dueLabel(due: IsoDate, today: IsoDate): string {
  if (due === today) return labels.due.today
  if (due === addDays(today, 1)) return labels.due.tomorrow
  if (due === addDays(today, -1)) return labels.due.yesterday
  return formatShortDate(due)
}

export function dueWithTimeLabel(task: DatedTask & { due: IsoDate }, today: IsoDate): string {
  const day = dueLabel(task.due, today)
  const time = localDueTime(task)
  return time === null ? day : `${day} ${time}`
}

export function foreignDueTimeZone(task: Pick<Task, "dueTime" | "dueTimeZone">, deviceZone: string): string | null {
  if (task.dueTime === null || task.dueTimeZone === null) return null
  return task.dueTimeZone === deviceZone ? null : task.dueTimeZone
}

export function dayHeading(date: IsoDate, today: IsoDate): { title: string; detail: string } {
  const long = formatLongDate(date)
  if (date === today) return { title: labels.due.today, detail: long }
  if (date === addDays(today, 1)) return { title: labels.due.tomorrow, detail: long }
  return { title: capitalize(long), detail: "" }
}
