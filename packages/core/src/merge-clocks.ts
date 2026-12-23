import { currentClock, floorOf, READING_WINDOW, type Stamp, type StampedRow, timeOf } from "./list-copy"

// Grows with the gap, never by more than 45 seconds.
function squeezed(gap: number): number {
  return Math.min(gap, Math.round(1000 * Math.log2(1 + gap)))
}

function idealClock(stamp: Stamp, row: StampedRow): number {
  const floor = floorOf(row)
  if (!stamp.edited) {
    const firstRead = timeOf(row.source?.mergedSince ?? row.source?.importedAt)
    return floor + 1 + (Number.isFinite(firstRead) ? squeezed(Math.max(0, stamp.at - firstRead)) : 0)
  }
  const natural = floor + 2 * READING_WINDOW
  return stamp.at >= natural ? stamp.at : natural - 1 - squeezed(natural - stamp.at)
}

/*
 * The clock with which a value goes into a shared row. Another relative may be merging the same list at the same
 * moment, offline, and the clocks alone will settle the two. So values read from the source stay within a minute
 * after the row was first read, the most recent reading ahead, and edits made in Tickleaf come after them, in order,
 * with their own time as soon as it is late enough.
 */
export function clockFor(stamp: Stamp, row: StampedRow, field: string): number {
  return Math.max(idealClock(stamp, row), currentClock(row, field) + 1)
}

export const DELETED_IN_SOURCE_DELAY = 1

/** Someone's work on a task keeps it when another relative finds, at the same moment, that it left the source. */
export const KEPT_DELAY = 2

/** Someone's deletion of a subtask holds when another relative finds, at the same moment, that its task is back. */
export const DELETED_BY_SOMEBODY_DELAY = 3

const PRIMES = [0x9e3779b1, 0x85ebca77, 0xc2b2ae3d, 0x27d4eb2f]

function hash32(text: string, seed: number): number {
  let hash = seed
  for (let index = 0; index < text.length; index += 1) {
    hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193)
    hash ^= hash >>> 15
  }
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b)
  hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35)
  return (hash ^ (hash >>> 16)) >>> 0
}

/** The same id on every device for the same key, so that relatives adding one task separately add one row. */
export function derivedId(key: string): string {
  const hex = PRIMES.map((prime, index) => hash32(`${index}${key}`, prime).toString(16).padStart(8, "0")).join("")
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20)}`
}
