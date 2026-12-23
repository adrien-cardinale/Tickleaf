import { addDays, addMonths, dayOfMonth, makeDate, nextDayMonth, upcomingWeekday, type Weekday } from "./dates"
import type { QuickAddVocabulary, RepeatVocabulary } from "./quick-add-vocabulary"
import { firstOccurrence, MAX_RECURRENCE_INTERVAL, type Recurrence, recurrenceRule } from "./recurrence"
import type { IsoDate } from "./types"

type Series = { recurrence: Recurrence; start: IsoDate }

export type ExtractedRepeat = { text: string; recurrence: Recurrence | null; start: IsoDate | null }

type Groups = Record<string, string | undefined>

function without(text: string, start: number, length: number): string {
  return `${text.slice(0, start)} ${text.slice(start + length)}`
}

function weeklySeries(weekdays: readonly Weekday[], interval: number, today: IsoDate): Series {
  const [only, ...others] = weekdays
  if (only !== undefined && others.length === 0) {
    return { recurrence: { unit: "week", interval }, start: upcomingWeekday(only, today) }
  }
  const recurrence = recurrenceRule({ unit: "week", interval, weekdays: [...weekdays] })
  return { recurrence, start: firstOccurrence(today, recurrence) }
}

function yearlySeries(day: number, month: number, interval: number, today: IsoDate): Series | null {
  const start = nextDayMonth(day, month, today)
  return start === null ? null : { recurrence: { unit: "year", interval }, start }
}

function monthDaySeries(day: number, interval: number, today: IsoDate): Series | null {
  if (day < 1 || day > 31) return null
  const thisMonth = addMonths(today, 0, day)
  const start = thisMonth < today ? addMonths(today, 1, day) : thisMonth
  const rule = { unit: "month", interval } as const
  return { recurrence: dayOfMonth(start) < day ? { ...rule, anchorDay: day } : rule, start }
}

function nthSeries(groups: Groups, interval: number, today: IsoDate, words: RepeatVocabulary): Series {
  const nth = { index: words.nthOf(String(groups.nth)), weekdays: words.weekdaysOf(String(groups.nthDay)) }
  const month = groups.month === undefined ? null : words.monthOf(groups.month)
  const yearly = month !== null || (groups.unit !== undefined && words.periodOf(groups.unit).unit === "year")
  const recurrence = recurrenceRule({ unit: yearly ? "year" : "month", interval, nth })
  const isThisMonth = month === null || month === Number(today.slice(5, 7))
  const from = isThisMonth ? today : (nextDayMonth(1, month, today) ?? today)
  return { recurrence, start: firstOccurrence(from, recurrence) }
}

function seriesOf(groups: Groups, today: IsoDate, words: RepeatVocabulary): Series | null {
  const period = groups.unit === undefined ? null : words.periodOf(groups.unit)
  const steps = groups.interval === undefined ? 1 : words.intervalOf(groups.interval)
  const interval = steps * (period?.interval ?? 1)
  if (interval < 1 || interval > MAX_RECURRENCE_INTERVAL) return null
  if (groups.days !== undefined) return weeklySeries(words.weekdaysOf(groups.days), interval, today)
  if (groups.nth !== undefined) return nthSeries(groups, interval, today, words)
  if (groups.monthDay !== undefined) {
    const day = Number.parseInt(groups.monthDay, 10)
    if (groups.month === undefined) return monthDaySeries(day, interval, today)
    return yearlySeries(day, words.monthOf(groups.month), interval, today)
  }
  if (period === null) return null
  const recurrence = { unit: period.unit, interval }
  return { recurrence, start: firstOccurrence(today, recurrence) }
}

function extractDateAfter(
  text: string,
  prefix: RegExp,
  today: IsoDate,
  vocabulary: QuickAddVocabulary,
): { text: string; date: IsoDate } | null {
  const match = text.match(prefix)
  if (!match) return null
  const start = match.index ?? 0
  const rest = text.slice(start + match[0].length)
  for (const rule of vocabulary.dateRules) {
    const found = rest.match(rule.pattern)
    if (!found || rest.slice(0, found.index).trim() !== "") continue
    const date = rule.resolve(found, today)
    if (date === null) continue
    return { text: without(text, start, match[0].length + (found.index ?? 0) + found[0].length), date }
  }
  return null
}

function lastDayOf(start: IsoDate, count: number, unit: string, words: RepeatVocabulary): IsoDate {
  const period = words.periodOf(unit)
  const length = count * period.interval
  if (period.unit === "month") return addDays(addMonths(start, length), -1)
  if (period.unit === "year") return addDays(addMonths(start, 12 * length), -1)
  return addDays(start, (period.unit === "week" ? 7 : 1) * length - 1)
}

type End = { text: string; end: Pick<Recurrence, "until" | "remaining"> }

function extractEnd(text: string, start: IsoDate, today: IsoDate, vocabulary: QuickAddVocabulary): End {
  const { untilPattern, countPattern, durationPattern } = vocabulary.repeat
  const until = extractDateAfter(text, untilPattern, today, vocabulary)
  if (until !== null) return { text: until.text, end: { until: until.date } }
  const counted = text.match(countPattern)
  const remaining = Number(counted?.groups?.count ?? 0)
  if (counted && remaining > 0) {
    return { text: without(text, counted.index ?? 0, counted[0].length), end: { remaining } }
  }
  const lasting = text.match(durationPattern)
  const { count, unit } = lasting?.groups ?? {}
  if (!lasting || count === undefined || unit === undefined) return { text, end: {} }
  const length = vocabulary.repeat.intervalOf(count)
  if (length < 1) return { text, end: {} }
  return {
    text: without(text, lasting.index ?? 0, lasting[0].length),
    end: { until: lastDayOf(start, length, unit, vocabulary.repeat) },
  }
}

function findSeries(text: string, today: IsoDate, words: RepeatVocabulary): (Series & { text: string }) | null {
  for (const pattern of words.patterns) {
    const match = text.match(pattern)
    if (!match) continue
    const series = seriesOf(match.groups ?? {}, today, words)
    if (series !== null) return { ...series, text: without(text, match.index ?? 0, match[0].length) }
  }
  return null
}

export function extractRepeat(text: string, today: IsoDate, vocabulary: QuickAddVocabulary): ExtractedRepeat {
  const found = findSeries(text, today, vocabulary.repeat)
  if (found === null) return { text, recurrence: null, start: null }
  const chosen = extractDateAfter(found.text, vocabulary.repeat.startPattern, today, vocabulary)
  const series = chosen === null ? found : findSeries(text, chosen.date, vocabulary.repeat)
  const start = series?.start ?? found.start
  const { text: rest, end } = extractEnd(chosen?.text ?? found.text, start, today, vocabulary)
  return { text: rest, recurrence: { ...(series ?? found).recurrence, ...end }, start }
}

export function dayMonthRule(pattern: RegExp, monthOf: (word: string) => number) {
  return {
    pattern,
    resolve: (match: RegExpMatchArray, today: IsoDate): IsoDate | null => {
      const { day, month, year } = match.groups ?? {}
      const dayNumber = Number.parseInt(String(day), 10)
      const monthNumber = monthOf(String(month))
      if (year === undefined) return nextDayMonth(dayNumber, monthNumber, today)
      return makeDate(Number(year), monthNumber, dayNumber)
    },
  }
}
