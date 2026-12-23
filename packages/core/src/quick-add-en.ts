import { addDays, isIsoDate, nextWeekday, type Weekday } from "./dates"
import { dayMonthRule } from "./quick-add-repeat"
import {
  ALL_WEEKDAYS,
  anyOf,
  dueTimeOf,
  indexIn,
  type QuickAddVocabulary,
  type RepeatVocabulary,
  WEEKEND,
  WORKDAYS,
  wholeWords,
} from "./quick-add-vocabulary"
import type { NthWeekday } from "./recurrence"
import type { DueTime } from "./types"

const WEEKDAYS: readonly (readonly string[])[] = [
  ["sunday", "sun", "sundays"],
  ["monday", "mon", "mondays"],
  ["tuesday", "tue", "tues", "tuesdays"],
  ["wednesday", "wed", "wednesdays"],
  ["thursday", "thu", "thur", "thurs", "thursdays"],
  ["friday", "fri", "fridays"],
  ["saturday", "sat", "saturdays"],
]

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

const NUMBERS = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"]

const ORDINALS: readonly (readonly string[])[] = [
  ["first", "1st"],
  ["second", "2nd", "other"],
  ["third", "3rd"],
  ["fourth", "4th"],
]

const FULL_WEEKDAYS = WEEKDAYS.map(([name]) => name).join("|")
const PLURAL_WEEKDAYS = WEEKDAYS.map(([name]) => `${name}s`).join("|")
const DAY = `(?:${anyOf(WEEKDAYS.flat())}|weekends?)(?![\\p{L}\\d])\\.?`
const MONTH = `(?:${anyOf(MONTHS.flat())})(?![\\p{L}\\d])`
const AND = "\\s*(?:,\\s*and\\s|,|&|\\sand\\s)\\s*(?:(?:on|every)\\s+)?"
const DAYS = `(?<days>${DAY}(?:${AND}${DAY})*)`
const NTH = "(?<nth>first|1st|second|2nd|third|3rd|fourth|4th|last)"
const WORKDAY = "(?:week\\s?days?|work(?:ing)?\\s?days?|business\\s+days?)"
const WEEKEND_DAY = "weekend\\s+days?"
const NTH_DAY = `(?<nthDay>${WEEKEND_DAY}|${WORKDAY}|${DAY})`
const ANY_NTH_DAY = `(?<nthDay>${WEEKEND_DAY}|${WORKDAY}|${DAY}|days?)`
const COUNT = `\\d{1,3}|${NUMBERS.join("|")}`
const INTERVAL = `(?:(?<interval>${COUNT}|\\d{1,2}(?:st|nd|rd|th)|other|second|third|fourth)\\s+)?`
const EVERY = "(?:every|each)"
const DAY_OF_MONTH = "(?<monthDay>\\d{1,2})(?:st|nd|rd|th)"
const UNITS = `${WORKDAY}|days?|weeks?|fortnights?|months?|quarters?|years?`

function weekdayOf(word: string): Weekday {
  return indexIn(WEEKDAYS, word) as Weekday
}

function monthOf(word: string): number {
  return indexIn(MONTHS, word) + 1
}

function weekdaysOf(words: string): Weekday[] {
  const text = words.toLowerCase()
  if (/^(?:week\s?day|work|business)/.test(text)) return [...WORKDAYS]
  if (/^days?$/.test(text)) return [...ALL_WEEKDAYS]
  const named = text.match(/\p{L}+/gu) ?? []
  return named.flatMap((word) => {
    if (word.startsWith("weekend")) return [...WEEKEND]
    return indexIn(WEEKDAYS, word) === -1 ? [] : [weekdayOf(word)]
  })
}

function periodOf(word: string): ReturnType<RepeatVocabulary["periodOf"]> {
  const normalized = word.toLowerCase()
  if (/week\s?day|work|business/.test(normalized)) return { unit: "weekday", interval: 1 }
  if (normalized.startsWith("day")) return { unit: "day", interval: 1 }
  if (normalized.startsWith("week")) return { unit: "week", interval: 1 }
  if (normalized.startsWith("fortnight")) return { unit: "week", interval: 2 }
  if (normalized.startsWith("month")) return { unit: "month", interval: 1 }
  if (normalized.startsWith("quarter")) return { unit: "month", interval: 3 }
  return { unit: "year", interval: 1 }
}

function intervalOf(word: string): number {
  const normalized = word.toLowerCase()
  if (/^\d/.test(normalized)) return Number.parseInt(normalized, 10)
  return Math.max(NUMBERS.indexOf(normalized), indexIn(ORDINALS, normalized)) + 1
}

function nthOf(word: string): NthWeekday["index"] {
  return word.toLowerCase() === "last" ? -1 : ((indexIn(ORDINALS, word) + 1) as NthWeekday["index"])
}

const repeat: RepeatVocabulary = {
  patterns: [
    `${EVERY}\\s+${INTERVAL}(?<unit>weeks?|fortnights?)\\s+(?:on\\s+)?${DAYS}`,
    `${EVERY}\\s+${INTERVAL}(?<unit>months?|quarters?|years?)\\s+on\\s+(?:the\\s+)?${NTH}\\s+${ANY_NTH_DAY}(?:\\s+of\\s+(?:the\\s+month|(?<month>${MONTH})))?`,
    `${EVERY}\\s+${INTERVAL}(?<unit>months?|quarters?)\\s+on\\s+(?:the\\s+)?${DAY_OF_MONTH}`,
    `(?:on\\s+)?(?:the\\s+)?${NTH}\\s+${ANY_NTH_DAY}\\s+of\\s+${EVERY}\\s+${INTERVAL}(?:(?<unit>months?|quarters?)|(?<month>${MONTH}))`,
    `(?:on\\s+)?the\\s+${DAY_OF_MONTH}\\s+of\\s+${EVERY}\\s+${INTERVAL}(?<unit>months?)`,
    `${EVERY}\\s+${NTH}\\s+${ANY_NTH_DAY}\\s+of\\s+(?:(?:the|each|every)\\s+month|(?<month>${MONTH}))`,
    `${EVERY}\\s+${NTH}\\s+${NTH_DAY}`,
    `${EVERY}\\s+(?<month>${MONTH})\\s+(?<monthDay>\\d{1,2})(?:st|nd|rd|th)?`,
    `${EVERY}\\s+(?<monthDay>\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(?<month>${MONTH})`,
    `${EVERY}\\s+${DAY_OF_MONTH}(?:\\s+(?:day\\s+)?of\\s+the\\s+month|(?!\\s+(?:${UNITS}|${DAY})))`,
    `${EVERY}\\s+(?:(?<interval>other)\\s+)?${DAYS}`,
    `on\\s+(?=${PLURAL_WEEKDAYS})${DAYS}`,
    `${EVERY}\\s+${INTERVAL}(?<unit>${UNITS})`,
  ].map((source) => wholeWords(source)),
  intervalOf,
  periodOf,
  weekdaysOf,
  nthOf,
  monthOf,
  startPattern: wholeWords("(?:starting|beginning|from)(?:\\s+(?:on|from))?"),
  untilPattern: wholeWords("until|till|til"),
  durationPattern: wholeWords(`for\\s+(?<count>${COUNT})\\s+(?<unit>days?|weeks?|months?|years?)`),
  countPattern: wholeWords("for\\s+(?<count>\\d{1,3})\\s+(?:times?|occurrences?)"),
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

const YEAR = "(?:,?\\s+(?<year>20\\d{2}))?"

export const englishVocabulary: QuickAddVocabulary = {
  dateRules: [
    { pattern: wholeWords("today"), resolve: (_, today) => today },
    { pattern: wholeWords("(?:the\\s+)?day\\s+after\\s+tomorrow"), resolve: (_, today) => addDays(today, 2) },
    { pattern: wholeWords("tomorrow"), resolve: (_, today) => addDays(today, 1) },
    {
      pattern: wholeWords("in\\s+(\\d{1,4})\\s+days?"),
      resolve: (match, today) => addDays(today, Number(match[1])),
    },
    {
      pattern: wholeWords(`(?:(?:on|next)\\s+)?(${FULL_WEEKDAYS})`),
      resolve: (match, today) => nextWeekday(weekdayOf(String(match[1])), today),
    },
    {
      pattern: /(?<![\p{L}\d-])(\d{4}-\d{2}-\d{2})(?![\p{L}\d-])/u,
      resolve: (match) => (isIsoDate(match[1]) ? match[1] : null),
    },
    dayMonthRule(
      wholeWords(`(?:on\\s+)?(?<month>${anyOf(MONTHS.flat())})\\.?\\s+(?<day>\\d{1,2})(?:st|nd|rd|th)?${YEAR}`),
      monthOf,
    ),
    dayMonthRule(
      new RegExp(
        `(?<![\\p{L}\\d./])(?:on\\s+)?(?<day>\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(?<month>${anyOf(MONTHS.flat())})${YEAR}(?![\\p{L}\\d])`,
        "iu",
      ),
      monthOf,
    ),
  ],
  repeat,
  timePattern: /(?<![\p{L}\d:])(?:at\s+)?(?:(\d{1,2})(?::(\d{2}))?\s?(am|pm)|(\d{1,2}):(\d{2}))(?![\p{L}\d:])/giu,
  timeOf,
}
