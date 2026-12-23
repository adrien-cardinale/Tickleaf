import type { Weekday } from "./dates"
import type { NthWeekday, RecurrenceRule } from "./recurrence"
import type { DueTime, IsoDate } from "./types"

export type DateRule = {
  pattern: RegExp
  resolve: (match: RegExpMatchArray, today: IsoDate) => IsoDate | null
}

/**
 * The patterns are tried in order. Each names what it reads with the groups interval, unit, days, nth, nthDay,
 * monthDay and month; the functions below give the meaning of the words found in these groups.
 */
export type RepeatVocabulary = {
  patterns: readonly RegExp[]
  intervalOf: (word: string) => number
  periodOf: (word: string) => Pick<RecurrenceRule, "unit" | "interval">
  weekdaysOf: (words: string) => Weekday[]
  nthOf: (word: string) => NthWeekday["index"]
  monthOf: (word: string) => number
  /** Followed by a date. */
  startPattern: RegExp
  untilPattern: RegExp
  /** Groups: count, unit. */
  durationPattern: RegExp
  /** Group: count. */
  countPattern: RegExp
}

export type QuickAddVocabulary = {
  dateRules: readonly DateRule[]
  repeat: RepeatVocabulary
  timePattern: RegExp
  timeOf: (match: RegExpMatchArray) => DueTime | null
}

export const WORKDAYS: readonly Weekday[] = [1, 2, 3, 4, 5]
export const WEEKEND: readonly Weekday[] = [0, 6]
export const ALL_WEEKDAYS: readonly Weekday[] = [0, 1, 2, 3, 4, 5, 6]

/** A pattern that only matches whole words. */
export function wholeWords(source: string, flags = "iu"): RegExp {
  return new RegExp(`(?<![\\p{L}\\d])(?:${source})(?![\\p{L}\\d])`, flags)
}

/** Longest first, so that "mardi" is not read as "mar". */
export function anyOf(words: readonly string[]): string {
  return [...words].sort((a, b) => b.length - a.length).join("|")
}

function pad(value: number): string {
  return String(value).padStart(2, "0")
}

export function dueTimeOf(hour: number, minute: number): DueTime | null {
  if (hour > 23 || minute > 59) return null
  return `${pad(hour)}:${pad(minute)}`
}

/** Index of the group of names that holds the word, or -1. */
export function indexIn(names: readonly (readonly string[])[], word: string): number {
  const normalized = word.toLowerCase().replace(/\.$/, "")
  return names.findIndex((aliases) => aliases.includes(normalized))
}
