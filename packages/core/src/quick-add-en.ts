import { addDays, isIsoDate, nextDayMonth, nextWeekday } from "./dates"
import { dueTimeOf, type QuickAddVocabulary, weekdayIn } from "./quick-add-vocabulary"
import type { RecurrenceUnit } from "./recurrence"
import type { DueTime } from "./types"

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"] as const

const MONTHS: readonly (readonly string[])[] = [
  ["january", "jan"],
  ["february", "feb"],
  ["march", "mar"],
  ["april", "apr"],
  ["may"],
  ["june", "jun"],
  ["july", "jul"],
  ["august", "aug"],
  ["september", "sept", "sep"],
  ["october", "oct"],
  ["november", "nov"],
  ["december", "dec"],
]

const WEEKDAY_WORDS = WEEKDAYS.join("|")
const MONTH_WORDS = MONTHS.flat().join("|")
const ORDINAL = "(?:st|nd|rd|th)?"

function weekdayOf(word: string) {
  return weekdayIn(WEEKDAYS, word)
}

function monthOf(word: string): number {
  const normalized = word.toLowerCase()
  return MONTHS.findIndex((names) => names.includes(normalized)) + 1
}

function unitOf(word: string): RecurrenceUnit {
  const normalized = word.toLowerCase()
  if (/weekday|workday|business/.test(normalized)) return "weekday"
  if (normalized.startsWith("day")) return "day"
  if (normalized.startsWith("week")) return "week"
  if (normalized.startsWith("month")) return "month"
  return "year"
}

function twelveHourTime(hours: string, minutes: string | undefined, meridiem: string): DueTime | null {
  const hour = Number(hours)
  if (hour < 1 || hour > 12) return null
  const offset = meridiem.toLowerCase() === "pm" ? 12 : 0
  return dueTimeOf((hour % 12) + offset, Number(minutes ?? 0))
}

function timeOf(match: RegExpMatchArray): DueTime | null {
  if (match[3] !== undefined) return twelveHourTime(String(match[1]), match[2], match[3])
  return dueTimeOf(Number(match[4]), Number(match[5]))
}

export const englishVocabulary: QuickAddVocabulary = {
  dateRules: [
    { pattern: /(?<![\p{L}\d])today(?![\p{L}\d])/iu, resolve: (_, today) => today },
    {
      pattern: /(?<![\p{L}\d])(?:the\s+)?day\s+after\s+tomorrow(?![\p{L}\d])/iu,
      resolve: (_, today) => addDays(today, 2),
    },
    { pattern: /(?<![\p{L}\d])tomorrow(?![\p{L}\d])/iu, resolve: (_, today) => addDays(today, 1) },
    {
      pattern: /(?<![\p{L}\d])in\s+(\d{1,4})\s+days?(?![\p{L}\d])/iu,
      resolve: (match, today) => addDays(today, Number(match[1])),
    },
    {
      pattern: new RegExp(`(?<![\\p{L}\\d])(?:(?:on|next)\\s+)?(${WEEKDAY_WORDS})(?![\\p{L}\\d])`, "iu"),
      resolve: (match, today) => nextWeekday(weekdayOf(String(match[1])), today),
    },
    {
      pattern: /(?<![\p{L}\d-])(\d{4}-\d{2}-\d{2})(?![\p{L}\d-])/u,
      resolve: (match) => (isIsoDate(match[1]) ? match[1] : null),
    },
    {
      pattern: new RegExp(
        `(?<![\\p{L}\\d])(?:on\\s+)?(${MONTH_WORDS})\\.?\\s+(\\d{1,2})${ORDINAL}(?![\\p{L}\\d])`,
        "iu",
      ),
      resolve: (match, today) => nextDayMonth(Number(match[2]), monthOf(String(match[1])), today),
    },
    {
      pattern: new RegExp(
        `(?<![\\p{L}\\d./])(?:on\\s+)?(\\d{1,2})${ORDINAL}\\s+(?:of\\s+)?(${MONTH_WORDS})(?![\\p{L}\\d])`,
        "iu",
      ),
      resolve: (match, today) => nextDayMonth(Number(match[1]), monthOf(String(match[2])), today),
    },
  ],
  weeklyPattern: new RegExp(`(?<![\\p{L}\\d])every\\s+(${WEEKDAY_WORDS})(?![\\p{L}\\d])`, "iu"),
  weekdayOf,
  intervalPattern:
    /(?<![\p{L}\d])every\s+(?:(\d{1,3})\s+)?(weekdays?|workdays?|business\s+days?|days?|weeks?|months?|years?)(?![\p{L}\d])/iu,
  unitOf,
  timePattern: /(?<![\p{L}\d:])(?:at\s+)?(?:(\d{1,2})(?::(\d{2}))?\s?(am|pm)|(\d{1,2}):(\d{2}))(?![\p{L}\d:])/giu,
  timeOf,
}
