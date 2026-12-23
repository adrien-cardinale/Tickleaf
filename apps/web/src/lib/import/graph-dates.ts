import { addDays, type IsoDate, isIsoDate, zonedInstant } from "@tickleaf/core"
import type { GraphDateTime } from "./graph-types"
import { dateInZone, dayStartingAt, resolveTimeZone } from "./time-zones"

const DATE_TIME = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2})(?::(\d{2})(?:\.(\d{1,3})\d*)?)?)?(Z|[+-]\d{2}:?\d{2})?$/i
const OLDEST_YEAR = "1900"
// Time zones go from UTC-10 (Hawaii) to UTC+13 (New Zealand in summer), leaving out a few islands.
const FIRST_HOUR_OF_NEXT_DAY = 11

/** Microsoft writes 0001-01-01 for "never". */
function isRealDate(date: string): boolean {
  return date >= OLDEST_YEAR && isIsoDate(date)
}

/** An instant such as createdDateTime, or null. */
export function parseTimestamp(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null
  const match = DATE_TIME.exec(value.trim())
  if (!match || !isRealDate(match[1] ?? "")) return null
  const [, date, time = "00:00", seconds = "00", fraction = "", offset = "Z"] = match
  const instant = new Date(`${date}T${time}:${seconds}.${fraction.padEnd(3, "0")}${offset.toUpperCase()}`)
  return Number.isNaN(instant.getTime()) ? null : instant.toISOString()
}

export type ReadInstant = { instant: Date; knownZone: boolean }

/** The instant of a dateTimeTimeZone. An unknown zone is read as UTC, and said so. */
export function readInstant(value: GraphDateTime | null | undefined): ReadInstant | null {
  const text = value?.dateTime?.trim() ?? ""
  const match = DATE_TIME.exec(text)
  if (!match || !isRealDate(match[1] ?? "")) return null
  const [, date = "", time = "00:00", seconds = "00", fraction = "", offset] = match
  if (offset !== undefined) {
    const timestamp = parseTimestamp(text)
    return timestamp === null ? null : { instant: new Date(timestamp), knownZone: true }
  }
  const zone = resolveTimeZone(value?.timeZone)
  const minute = zonedInstant(date, time, zone ?? "UTC").getTime()
  const instant = new Date(minute + Number(seconds) * 1000 + Number(fraction.padEnd(3, "0")))
  return Number.isNaN(instant.getTime()) ? null : { instant, knownZone: zone !== null }
}

/** guessed: the time of day matches no midnight that we know of, so the date is the most likely one. */
export type ReadDay = { date: IsoDate; guessed: boolean }

function nearestDay(instant: Date): IsoDate {
  const date = instant.toISOString().slice(0, 10)
  return instant.getUTCHours() < FIRST_HOUR_OF_NEXT_DAY ? date : addDays(date, 1)
}

/**
 * The day meant by a due date. To Do stores midnight where the user was, and Graph gives it back in UTC:
 * 15 April in Paris arrives as 14 April 22:00 UTC.
 */
export function readDay(value: GraphDateTime | null | undefined, localZone: string): ReadDay | null {
  const read = readInstant(value)
  if (read === null) return null
  const { instant, knownZone } = read
  const zone = resolveTimeZone(value?.timeZone) ?? "UTC"
  for (const candidate of [zone, "UTC", localZone]) {
    const date = dayStartingAt(instant, candidate)
    if (date !== null) return { date, guessed: !knownZone }
  }
  return { date: zone === "UTC" ? nearestDay(instant) : dateInZone(instant, zone), guessed: true }
}

export function describeDateTime(value: GraphDateTime): string {
  return `${value.dateTime ?? ""} ${value.timeZone ?? ""}`.trim()
}
