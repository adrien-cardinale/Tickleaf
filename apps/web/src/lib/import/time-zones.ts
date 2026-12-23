import { type IsoDate, isTimeZone, zonedInstant } from "@tickleaf/core"
import { WINDOWS_ZONES } from "./windows-zones"

const UTC = "UTC"

// Names that Microsoft documents or has sent, and that neither CLDR nor every browser knows.
const OTHER_NAMES: Readonly<Record<string, string>> = {
  z: UTC,
  gmt: UTC,
  "coordinated universal time": UTC,
  "tzone://microsoft/utc": UTC,
  "mid-atlantic standard time": "Etc/GMT+2",
  "kamchatka standard time": "Asia/Kamchatka",
  "america/santa_isabel": "America/Tijuana",
  "asia/astana": "Asia/Almaty",
  "asia/toshkent": "Asia/Tashkent",
  "asia/yangon": "Asia/Rangoon",
  "europe/kyiv": "Europe/Kiev",
}

const WINDOWS_NAMES = new Map(Object.entries(WINDOWS_ZONES).map(([name, zone]) => [name.toLowerCase(), zone]))

function lookUp(name: string): string | null {
  const key = name.toLowerCase()
  const zone = WINDOWS_NAMES.get(key) ?? OTHER_NAMES[key]
  if (zone !== undefined) return zone
  return isTimeZone(name) ? name : null
}

const resolved = new Map<string, string | null>()

/** IANA name of a Windows or IANA zone, UTC when none is given, null when the name is unknown. */
export function resolveTimeZone(name: string | null | undefined): string | null {
  const trimmed = name?.trim() ?? ""
  if (trimmed === "") return UTC
  const cached = resolved.get(trimmed)
  if (cached !== undefined) return cached
  // The documentation writes some names twice: "Asia/Toshkent (Tashkent)".
  const zone = lookUp(trimmed) ?? lookUp(trimmed.replace(/\s*\(.*\)$/, ""))
  resolved.set(trimmed, zone)
  return zone
}

const dateFormats = new Map<string, Intl.DateTimeFormat>()

function dateFormat(timeZone: string): Intl.DateTimeFormat {
  const cached = dateFormats.get(timeZone)
  if (cached) return cached
  const options = { timeZone, year: "numeric", month: "2-digit", day: "2-digit" } as const
  const format = new Intl.DateTimeFormat("en-US", options)
  dateFormats.set(timeZone, format)
  return format
}

export function dateInZone(instant: Date, timeZone: string): IsoDate {
  const parts = dateFormat(timeZone).formatToParts(instant)
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((entry) => entry.type === type)?.value ?? ""
  return `${part("year").padStart(4, "0")}-${part("month")}-${part("day")}`
}

// The same few due dates come back thousands of times in an account.
const daysByInstant = new Map<string, IsoDate | null>()

/** The day that starts at this instant in the zone, or null. Some days start at 1 a.m., when the clocks change. */
export function dayStartingAt(instant: Date, timeZone: string): IsoDate | null {
  const key = `${instant.getTime()} ${timeZone}`
  const cached = daysByInstant.get(key)
  if (cached !== undefined) return cached
  const date = dateInZone(instant, timeZone)
  const day = zonedInstant(date, "00:00", timeZone).getTime() === instant.getTime() ? date : null
  daysByInstant.set(key, day)
  return day
}
