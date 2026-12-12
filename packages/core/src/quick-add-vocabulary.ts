import type { Weekday } from "./dates"
import type { RecurrenceUnit } from "./recurrence"
import type { DueTime, IsoDate } from "./types"

export type DateRule = {
  pattern: RegExp
  resolve: (match: RegExpMatchArray, today: IsoDate) => IsoDate | null
}

export type QuickAddVocabulary = {
  dateRules: readonly DateRule[]
  weeklyPattern: RegExp
  weekdayOf: (word: string) => Weekday
  intervalPattern: RegExp
  unitOf: (word: string) => RecurrenceUnit
  timePattern: RegExp
  timeOf: (match: RegExpMatchArray) => DueTime | null
}

export function weekdayIn(names: readonly string[], word: string): Weekday {
  return names.indexOf(word.toLowerCase()) as Weekday
}

function pad(value: number): string {
  return String(value).padStart(2, "0")
}

export function dueTimeOf(hour: number, minute: number): DueTime | null {
  if (hour > 23 || minute > 59) return null
  return `${pad(hour)}:${pad(minute)}`
}
