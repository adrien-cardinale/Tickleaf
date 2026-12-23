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

const WEEKDAYS: readonly (readonly string[])[] = [
  ["dimanche", "dim", "dimanches"],
  ["lundi", "lun", "lundis"],
  ["mardi", "mar", "mardis"],
  ["mercredi", "mer", "mercredis"],
  ["jeudi", "jeu", "jeudis"],
  ["vendredi", "ven", "vendredis"],
  ["samedi", "sam", "samedis"],
]

const MONTHS: readonly (readonly string[])[] = [
  ["janvier", "janv"],
  ["février", "fevrier", "févr", "fév"],
  ["mars"],
  ["avril", "avr"],
  ["mai"],
  ["juin"],
  ["juillet", "juil"],
  ["août", "aout"],
  ["septembre", "sept"],
  ["octobre", "oct"],
  ["novembre", "nov"],
  ["décembre", "decembre", "déc"],
]

const NUMBERS = ["un", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf", "dix", "onze", "douze"]

const ORDINALS: readonly (readonly string[])[] = [
  ["premier", "premiers", "1er", "1ers"],
  ["deuxième", "deuxièmes", "second", "seconds", "2e", "2ème"],
  ["troisième", "troisièmes", "3e", "3ème"],
  ["quatrième", "quatrièmes", "4e", "4ème"],
]

const FULL_WEEKDAYS = WEEKDAYS.map(([name]) => name).join("|")
const PLURAL_WEEKDAYS = WEEKDAYS.map(([name]) => `${name}s`).join("|")
const DAY = `(?:${anyOf(WEEKDAYS.flat())}|week-?ends?)(?![\\p{L}\\d])\\.?`
const MONTH = `(?:${anyOf(MONTHS.flat())})(?![\\p{L}\\d])`
const EVERY = "(?:tous\\s+les|toutes\\s+les|chaque)"
const AND = `\\s*(?:,\\s*et\\s|,|&|\\set\\s)\\s*(?:(?:le|les|${EVERY})\\s+)?`
const DAYS = `(?<days>${DAY}(?:${AND}${DAY})*)`
const NTH = `(?<nth>${anyOf(ORDINALS.flat())}|derniers?)`
const WORKDAY = "jours?\\s+(?:ouvr(?:é|able)s?|de\\s+(?:la\\s+)?semaine)"
const WEEKEND_DAY = "jours?\\s+(?:de|du)\\s+week-?end"
const NTH_DAY = `(?<nthDay>${WEEKEND_DAY}|${WORKDAY}|${DAY})`
const ANY_NTH_DAY = `(?<nthDay>${WEEKEND_DAY}|${WORKDAY}|${DAY}|jours?)`
const COUNT = `\\d{1,3}|${NUMBERS.join("|")}`
const INTERVAL = `(?:(?<interval>${COUNT}|deuxièmes?|troisièmes?|quatrièmes?)\\s+)?`
const DAY_OF_MONTH = "(?<monthDay>1er|\\d{1,2})"
const YEARS = "ans?|années?"
const MONTHLY = "mois|trimestres?|semestres?"
const UNITS = `${WORKDAY}|jours?|semaines?|quinzaines?|${MONTHLY}|${YEARS}`
const OF_MONTH = `d(?:e\\s+|u\\s+mois\\s+de\\s+|['’])(?<month>${MONTH})`

function weekdayOf(word: string): Weekday {
  return indexIn(WEEKDAYS, word) as Weekday
}

function monthOf(word: string): number {
  return indexIn(MONTHS, word) + 1
}

function weekdaysOf(words: string): Weekday[] {
  const text = words.toLowerCase()
  if (/^jours?$/.test(text)) return [...ALL_WEEKDAYS]
  if (/^jours?\s.*week-?end/.test(text)) return [...WEEKEND]
  if (/^jours?\s/.test(text)) return [...WORKDAYS]
  const named = text.match(/week-?end|\p{L}+/gu) ?? []
  return named.flatMap((word) => {
    if (word.startsWith("week")) return [...WEEKEND]
    return indexIn(WEEKDAYS, word) === -1 ? [] : [weekdayOf(word)]
  })
}

function periodOf(word: string): ReturnType<RepeatVocabulary["periodOf"]> {
  const normalized = word.toLowerCase()
  if (/^jours?\s/.test(normalized)) return { unit: "weekday", interval: 1 }
  if (normalized.startsWith("jour")) return { unit: "day", interval: 1 }
  if (normalized.startsWith("semaine")) return { unit: "week", interval: 1 }
  if (normalized.startsWith("quinzaine")) return { unit: "week", interval: 2 }
  if (normalized === "mois") return { unit: "month", interval: 1 }
  if (normalized.startsWith("trimestre")) return { unit: "month", interval: 3 }
  if (normalized.startsWith("semestre")) return { unit: "month", interval: 6 }
  return { unit: "year", interval: 1 }
}

function intervalOf(word: string): number {
  const normalized = word.toLowerCase()
  if (/^\d/.test(normalized)) return Number.parseInt(normalized, 10)
  return Math.max(NUMBERS.indexOf(normalized), indexIn(ORDINALS, normalized)) + 1
}

function nthOf(word: string): NthWeekday["index"] {
  return word.toLowerCase().startsWith("dernier") ? -1 : ((indexIn(ORDINALS, word) + 1) as NthWeekday["index"])
}

const repeat: RepeatVocabulary = {
  patterns: [
    `${EVERY}\\s+${INTERVAL}(?<unit>semaines?|quinzaines?)\\s*,?\\s+(?:les?\\s+)?${DAYS}`,
    `une\\s+(?<unit>semaine)\\s+sur\\s+(?<interval>${COUNT})\\s*,?\\s+(?:les?\\s+)?${DAYS}`,
    `${EVERY}\\s+${INTERVAL}(?<unit>${MONTHLY}|${YEARS})\\s*,?\\s+(?:le|au)\\s+${NTH}\\s+${ANY_NTH_DAY}(?:\\s+(?:du\\s+mois|${OF_MONTH}))?`,
    `${EVERY}\\s+${INTERVAL}(?<unit>${MONTHLY})\\s*,?\\s+le\\s+${DAY_OF_MONTH}`,
    `(?:le\\s+)?${NTH}\\s+${ANY_NTH_DAY}\\s+de\\s+(?:chaque|tous\\s+les)\\s+${INTERVAL}(?:(?<unit>${MONTHLY})|(?:mois\\s+de\\s+)?(?<month>${MONTH}))`,
    `(?:le\\s+)?${DAY_OF_MONTH}\\s+de\\s+(?:chaque|tous\\s+les)\\s+${INTERVAL}(?<unit>mois)`,
    `${EVERY}\\s+${NTH}\\s+${ANY_NTH_DAY}\\s+(?:du\\s+mois|${OF_MONTH})`,
    `${EVERY}\\s+${NTH}\\s+${NTH_DAY}`,
    `${EVERY}\\s+${DAY_OF_MONTH}\\s+du\\s+mois`,
    `${EVERY}\\s+${DAY_OF_MONTH}\\s+(?<month>${MONTH})`,
    `un\\s+(?<days>${DAY})\\s+sur\\s+(?<interval>${COUNT})`,
    `une?\\s+(?<unit>${UNITS})\\s+sur\\s+(?<interval>${COUNT})`,
    `${EVERY}\\s+${DAYS}`,
    `les\\s+(?=${PLURAL_WEEKDAYS})${DAYS}`,
    `${EVERY}\\s+${INTERVAL}(?<unit>${UNITS})`,
  ].map((source) => wholeWords(source)),
  intervalOf,
  periodOf,
  weekdaysOf,
  nthOf,
  monthOf,
  startPattern: wholeWords("(?:à\\s+partir\\s+d(?:u|e)|dès)(?:\\s+le)?"),
  untilPattern: /(?<![\p{L}\d])jusqu(?:['’]|e\s+)(?:au|à|en)(?:\s+le)?(?![\p{L}\d])/iu,
  durationPattern: wholeWords(`pendant\\s+(?<count>${COUNT})\\s+(?<unit>jours?|semaines?|${MONTHLY}|${YEARS})`),
  countPattern: wholeWords("(?:pour|pendant)\\s+(?<count>\\d{1,3})\\s+(?:fois|occurrences?)"),
}

export const frenchVocabulary: QuickAddVocabulary = {
  dateRules: [
    { pattern: wholeWords("aujourd['’]hui"), resolve: (_, today) => today },
    { pattern: wholeWords("après-demain"), resolve: (_, today) => addDays(today, 2) },
    { pattern: /(?<![\p{L}\d-])demain(?![\p{L}\d])/iu, resolve: (_, today) => addDays(today, 1) },
    { pattern: wholeWords("dans (\\d{1,4}) jours?"), resolve: (match, today) => addDays(today, Number(match[1])) },
    {
      pattern: wholeWords(`(${FULL_WEEKDAYS})`),
      resolve: (match, today) => nextWeekday(weekdayOf(String(match[1])), today),
    },
    {
      pattern: /(?<![\p{L}\d-])(\d{4}-\d{2}-\d{2})(?![\p{L}\d-])/u,
      resolve: (match) => (isIsoDate(match[1]) ? match[1] : null),
    },
    dayMonthRule(
      /(?<![\p{L}\d./])(?<day>\d{1,2})(?<separator>[./])(?<month>\d{1,2})(?:\k<separator>(?<year>20\d{2}))?(?![\p{L}\d./])/u,
      Number,
    ),
    dayMonthRule(
      wholeWords(`(?:le\\s+)?(?<day>1er|\\d{1,2})\\s+(?<month>${anyOf(MONTHS.flat())})(?:\\.?\\s+(?<year>20\\d{2}))?`),
      monthOf,
    ),
  ],
  repeat,
  timePattern: /(?<![\p{L}\d:])(?:(?:à|a)\s+)?(\d{1,2})(?:h(\d{2})?|:(\d{2}))(?![\p{L}\d:])/giu,
  timeOf: (match) => dueTimeOf(Number(match[1]), Number(match[2] ?? match[3] ?? 0)),
}
