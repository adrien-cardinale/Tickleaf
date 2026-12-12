import { addDays, isIsoDate, nextDayMonth, nextWeekday } from "./dates"
import { dueTimeOf, type QuickAddVocabulary, weekdayIn } from "./quick-add-vocabulary"
import type { RecurrenceUnit } from "./recurrence"

const WEEKDAYS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"] as const

function weekdayOf(word: string) {
  return weekdayIn(WEEKDAYS, word)
}

function unitOf(word: string): RecurrenceUnit {
  const normalized = word.toLowerCase()
  if (normalized.includes("ouvr")) return "weekday"
  if (normalized.startsWith("jour")) return "day"
  if (normalized.startsWith("semaine")) return "week"
  if (normalized === "mois") return "month"
  return "year"
}

export const frenchVocabulary: QuickAddVocabulary = {
  dateRules: [
    { pattern: /(?<![\p{L}\d])aujourd['’]hui(?![\p{L}\d])/iu, resolve: (_, today) => today },
    { pattern: /(?<![\p{L}\d])après-demain(?![\p{L}\d])/iu, resolve: (_, today) => addDays(today, 2) },
    { pattern: /(?<![\p{L}\d-])demain(?![\p{L}\d])/iu, resolve: (_, today) => addDays(today, 1) },
    {
      pattern: /(?<![\p{L}\d])dans (\d{1,4}) jours?(?![\p{L}\d])/iu,
      resolve: (match, today) => addDays(today, Number(match[1])),
    },
    {
      pattern: /(?<![\p{L}\d])(lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)(?![\p{L}\d])/iu,
      resolve: (match, today) => nextWeekday(weekdayOf(String(match[1])), today),
    },
    {
      pattern: /(?<![\p{L}\d-])(\d{4}-\d{2}-\d{2})(?![\p{L}\d-])/u,
      resolve: (match) => (isIsoDate(match[1]) ? match[1] : null),
    },
    {
      pattern: /(?<![\p{L}\d./])(\d{1,2})[./](\d{1,2})(?![\p{L}\d./])/u,
      resolve: (match, today) => nextDayMonth(Number(match[1]), Number(match[2]), today),
    },
  ],
  weeklyPattern:
    /(?<![\p{L}\d])(?:tous\s+les|chaque)\s+(lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)s?(?![\p{L}\d])/iu,
  weekdayOf,
  intervalPattern:
    /(?<![\p{L}\d])(?:tous\s+les|toutes\s+les|chaque)\s+(?:(\d{1,3})\s+)?(jours?\s+ouvr(?:é|able)s?|jours?|semaines?|mois|ans?|années?)(?![\p{L}\d])/iu,
  unitOf,
  timePattern: /(?<![\p{L}\d:])(?:(?:à|a)\s+)?(\d{1,2})(?:h(\d{2})?|:(\d{2}))(?![\p{L}\d:])/giu,
  timeOf: (match) => dueTimeOf(Number(match[1]), Number(match[2] ?? match[3] ?? 0)),
}
