import type { IsoDate } from "./types"

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/

export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6

function pad(value: number): string {
  return String(value).padStart(2, "0")
}

export function toIsoDate(date: Date): IsoDate {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export function todayIso(now: Date = new Date()): IsoDate {
  return toIsoDate(now)
}

export function makeDate(year: number, month: number, day: number): IsoDate | null {
  const date = new Date(year, month - 1, day)
  const valid = date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
  return valid ? toIsoDate(date) : null
}

export function isIsoDate(value: unknown): value is IsoDate {
  if (typeof value !== "string") return false
  const match = ISO_DATE.exec(value)
  if (!match) return false
  return makeDate(Number(match[1]), Number(match[2]), Number(match[3])) === value
}

export function fromIsoDate(value: IsoDate): Date {
  const [year = 1970, month = 1, day = 1] = value.split("-").map(Number)
  return new Date(year, month - 1, day)
}

export function addDays(value: IsoDate, days: number): IsoDate {
  const date = fromIsoDate(value)
  date.setDate(date.getDate() + days)
  return toIsoDate(date)
}

export function weekdayOf(value: IsoDate): Weekday {
  return fromIsoDate(value).getDay() as Weekday
}

export function nextWeekday(weekday: Weekday, today: IsoDate): IsoDate {
  const current = weekdayOf(today)
  const delta = (weekday - current + 7) % 7
  return addDays(today, delta === 0 ? 7 : delta)
}

const MAX_YEARS_BETWEEN_LEAP_DAYS = 8

export function nextDayMonth(day: number, month: number, today: IsoDate): IsoDate | null {
  const year = fromIsoDate(today).getFullYear()
  for (let offset = 0; offset <= MAX_YEARS_BETWEEN_LEAP_DAYS; offset += 1) {
    const date = makeDate(year + offset, month, day)
    if (date !== null && date >= today) return date
  }
  return null
}

export function upcomingWeekday(weekday: Weekday, today: IsoDate): IsoDate {
  const current = weekdayOf(today)
  return addDays(today, (weekday - current + 7) % 7)
}

export function dayOfMonth(value: IsoDate): number {
  return fromIsoDate(value).getDate()
}

export function addMonths(value: IsoDate, months: number, day: number = dayOfMonth(value)): IsoDate {
  const date = fromIsoDate(value)
  const target = new Date(date.getFullYear(), date.getMonth() + months, 1)
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate()
  target.setDate(Math.min(day, lastDay))
  return toIsoDate(target)
}

export function daysBetween(from: IsoDate, to: IsoDate): number {
  return Math.round((fromIsoDate(to).getTime() - fromIsoDate(from).getTime()) / 86_400_000)
}

export function isWeekend(value: IsoDate): boolean {
  const day = weekdayOf(value)
  return day === 0 || day === 6
}

export function upcomingWorkday(today: IsoDate): IsoDate {
  let date = today
  while (isWeekend(date)) date = addDays(date, 1)
  return date
}
