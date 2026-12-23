import { nextDayMonth } from "./dates"
import { englishVocabulary } from "./quick-add-en"
import type { DateRule, QuickAddVocabulary } from "./quick-add-vocabulary"
import type { Language } from "./types"

const MONTHS = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
] as const

// "may" is an ordinary word elsewhere ("may 2 áo" in Vietnamese: sew two shirts).
const MONTH_WORDS = MONTHS.filter((name) => name !== "may").join("|")

const MONTH_FIRST: ReadonlySet<Language> = new Set(["hu", "ja", "ko", "lt", "zh-Hans", "zh-Hant"])

function monthOf(word: string): number {
  return (MONTHS as readonly string[]).indexOf(word.toLowerCase()) + 1
}

function isTwoDigits(value: string): boolean {
  return value.length === 2
}

function slashRule(monthFirst: boolean): DateRule {
  return {
    pattern: /(?<![\p{L}\d./])(\d{1,2})\/(\d{1,2})(?![\p{L}\d./])/u,
    resolve: (match, today) => {
      const [first, second] = [String(match[1]), String(match[2])]
      const isFraction = !isTwoDigits(first) && !isTwoDigits(second)
      if (isFraction) return null
      const [day, month] = monthFirst ? [second, first] : [first, second]
      return nextDayMonth(Number(day), Number(month), today)
    },
  }
}

function dottedRule(monthFirst: boolean): DateRule {
  return {
    pattern: /(?<![\p{L}\d./])(\d{1,2})\.\s?(\d{1,2})\.(?![\p{L}\d])/u,
    resolve: (match, today) => {
      const [first, second] = [Number(match[1]), Number(match[2])]
      return monthFirst ? nextDayMonth(second, first, today) : nextDayMonth(first, second, today)
    },
  }
}

const ENGLISH_MONTH_RULES: readonly DateRule[] = [
  {
    pattern: new RegExp(`(?<![\\p{L}\\d])(${MONTH_WORDS})\\s+(\\d{1,2})(?![\\p{L}\\d])`, "iu"),
    resolve: (match, today) => nextDayMonth(Number(match[2]), monthOf(String(match[1])), today),
  },
  {
    pattern: new RegExp(`(?<![\\p{L}\\d./])(\\d{1,2})\\s+(${MONTH_WORDS})(?![\\p{L}\\d])`, "iu"),
    resolve: (match, today) => nextDayMonth(Number(match[1]), monthOf(String(match[2])), today),
  },
]

function readsShortMonths({ pattern }: DateRule): boolean {
  return pattern.test("jan 5") || pattern.test("5 jan")
}

/**
 * For the languages without their own vocabulary: ISO dates, numeric dates and the full English words. Abbreviations
 * and "8 am" stay in the title, because they are ordinary words elsewhere ("Treffen um 8 am Bahnhof" in German).
 */
export function fallbackVocabulary(language: Language): QuickAddVocabulary {
  const monthFirst = MONTH_FIRST.has(language)
  return {
    ...englishVocabulary,
    dateRules: [
      ...englishVocabulary.dateRules.filter((rule) => !readsShortMonths(rule)),
      ...ENGLISH_MONTH_RULES,
      slashRule(monthFirst),
      dottedRule(monthFirst),
    ],
    timePattern: /(?<![\p{L}\d:])(?:at\s+)?(?:(\d{1,2})(?::(\d{2}))?(am|pm)|(\d{1,2}):(\d{2}))(?![\p{L}\d:])/giu,
  }
}
