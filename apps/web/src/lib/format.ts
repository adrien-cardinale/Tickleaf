import {
  addDays,
  type DatedTask,
  type DueTime,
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
import { defaultTag } from "@/lib/i18n/languages"
import { activeLanguage, activeTag, weekStartsOn } from "@/lib/i18n/locale"
import { labels } from "@/lib/labels"

type DateStyle =
  | "long"
  | "short"
  | "medium"
  | "time"
  | "dateTime"
  | "weekday"
  | "shortWeekday"
  | "narrowWeekday"
  | "month"

const DAY: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short" }
const TIME: Intl.DateTimeFormatOptions = { hour: "numeric", minute: "2-digit" }

const DATE_STYLES: Record<DateStyle, Intl.DateTimeFormatOptions> = {
  long: { weekday: "long", day: "numeric", month: "long" },
  short: DAY,
  medium: { year: "numeric", month: "short", day: "numeric" },
  time: TIME,
  dateTime: { ...DAY, ...TIME },
  weekday: { weekday: "long" },
  shortWeekday: { weekday: "short" },
  narrowWeekday: { weekday: "narrow" },
  month: { month: "long" },
}

// Repeats and date fields count in Gregorian days; only Persian has another everyday calendar that we follow.
const LOCAL_CALENDARS: ReadonlySet<Language> = new Set(["fa"])

const dateFormats = new Map<string, Intl.DateTimeFormat>()

function tagFor(language: Language): string {
  return language === activeLanguage ? activeTag : defaultTag(language)
}

function dateFormat(style: DateStyle, language: Language): Intl.DateTimeFormat {
  const tag = tagFor(language)
  const key = `${tag} ${style}`
  const known = dateFormats.get(key)
  if (known) return known
  const calendar = LOCAL_CALENDARS.has(language) ? undefined : "gregory"
  const created = new Intl.DateTimeFormat(tag, { ...DATE_STYLES[style], calendar })
  dateFormats.set(key, created)
  return created
}

function formatIn(date: Date, style: DateStyle, language: Language): string {
  return dateFormat(style, language).format(date)
}

export function formatNumber(
  value: number,
  options: Intl.NumberFormatOptions = {},
  language: Language = activeLanguage,
): string {
  return new Intl.NumberFormat(tagFor(language), options).format(value)
}

/** A due time ("14:30") the way the region writes it: "2:30 PM", "14.30", "٢:٣٠ م". */
export function formatTime(time: DueTime, language: Language = activeLanguage): string {
  const [hours = 0, minutes = 0] = time.split(":").map(Number)
  return formatIn(new Date(2000, 0, 1, hours, minutes), "time", language)
}

const ELAPSED_UNITS: readonly [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 365 * 86_400],
  ["month", 30 * 86_400],
  ["day", 86_400],
  ["hour", 3_600],
  ["minute", 60],
]

/** "3 minutes ago", with the largest unit that fits. */
export function formatElapsed(timestamp: string, now: Date = new Date(), language: Language = activeLanguage): string {
  const seconds = Math.max(0, Math.round((now.getTime() - new Date(timestamp).getTime()) / 1000))
  const [unit, length] = ELAPSED_UNITS.find(([, size]) => seconds >= size) ?? ["second", 1]
  return new Intl.RelativeTimeFormat(tagFor(language), { numeric: "always" }).format(
    -Math.round(seconds / length),
    unit,
  )
}

export function capitalize(text: string): string {
  return text.charAt(0).toLocaleUpperCase(activeLanguage) + text.slice(1)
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
  const date = new Date(timestamp)
  if (language === "fr") return `${formatIn(date, "short", language)} ${formatIn(date, "time", language)}`
  return formatIn(date, "dateTime", language)
}

export function formatDate(value: IsoDate, language: Language = activeLanguage): string {
  return formatIn(fromIsoDate(value), "medium", language)
}

const A_SUNDAY = 7

function weekdayIn(weekday: Weekday, style: DateStyle, language: Language): string {
  return formatIn(new Date(2024, 0, A_SUNDAY + weekday), style, language)
}

export function weekdayName(weekday: Weekday, language: Language = activeLanguage): string {
  return weekdayIn(weekday, "weekday", language)
}

const WEEK: readonly Weekday[] = [0, 1, 2, 3, 4, 5, 6]

/** For a button: one letter each ("月", "ن"), or "Mon", "Tue" for the whole week when two days share a letter. */
export function weekdayButtonName(weekday: Weekday, language: Language = activeLanguage): string {
  const letters = WEEK.map((day) => weekdayIn(day, "narrowWeekday", language))
  const isDistinct = new Set(letters).size === WEEK.length
  // The short names of Portugal are whole words ("segunda"); Brazil has the usual "seg".
  const shortLanguage = language === "pt-PT" ? "pt-BR" : language
  const name = isDistinct
    ? weekdayIn(weekday, "narrowWeekday", language)
    : weekdayIn(weekday, "shortWeekday", shortLanguage)
  return name.replace(/\.$/, "")
}

/** In the order of a week in the region: Monday first in Europe, Sunday in the United States. */
export function sortWeekdays(weekdays: readonly Weekday[], first: Weekday = weekStartsOn()): Weekday[] {
  const rank = (weekday: Weekday) => (weekday - first + 7) % 7
  return [...weekdays].sort((a, b) => rank(a) - rank(b))
}

export function joinWords(words: readonly string[]): string {
  return new Intl.ListFormat(activeTag, { type: "conjunction" }).format(words)
}

function weekdayNames(weekdays: readonly Weekday[]): string {
  return joinWords(sortWeekdays(weekdays).map((weekday) => weekdayName(weekday)))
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
  return labels.recurrence.onDayOfMonth(every, day, formatIn(fromIsoDate(due), "month", activeLanguage))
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
  return time === null ? day : `${day} ${formatTime(time)}`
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
