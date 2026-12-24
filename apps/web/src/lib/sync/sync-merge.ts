import { clockOf, DEFAULT_CLOCK, type FieldClocks } from "@tickleaf/core"

export type ClockedRow = { id: string; createdAt: string; updatedAt: string; clocks: FieldClocks }
export type MergeableRow = ClockedRow & Record<string, unknown>

export type RowMerge = {
  row: MergeableRow
  /** Some values differ from the local ones. */
  changed: boolean
  /** The local row knows less than the merge, be it a date. */
  learned: boolean
  /** The other copy holds everything the merge holds: sending the row back would teach nothing. */
  covered: boolean
}

/** The row reduced to these fields and their clocks. */
export function pickFields(row: MergeableRow, fields: readonly string[]): MergeableRow {
  const { id, createdAt, updatedAt } = row
  const clocks = Object.entries(row.clocks).filter(([field]) => field === DEFAULT_CLOCK || fields.includes(field))
  const values = fields.map((field) => [field, row[field]])
  return { ...Object.fromEntries(values), id, createdAt, updatedAt, clocks: Object.fromEntries(clocks) }
}

function compareText(left: string, right: string): number {
  if (left === right) return 0
  return left < right ? -1 : 1
}

function compareTimes(left: string, right: string): number {
  return Date.parse(left) - Date.parse(right) || compareText(left, right)
}

function laterOf(left: string, right: string): string {
  return compareTimes(left, right) >= 0 ? left : right
}

function earlierOf(left: string, right: string): string {
  return compareTimes(left, right) <= 0 ? left : right
}

function sortedKeys(_key: string, value: unknown): unknown {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return value
  return Object.fromEntries(Object.entries(value).sort(([left], [right]) => compareText(left, right)))
}

function canonical(value: unknown): string {
  return JSON.stringify(value ?? null, sortedKeys)
}

export function isSameValue(left: unknown, right: unknown): boolean {
  return canonical(left) === canonical(right)
}

// Equal clocks are settled by the value itself, the only thing every device sees alike.
function compareFields(local: MergeableRow, incoming: MergeableRow, field: string): number {
  return (
    compareTimes(clockOf(local, field), clockOf(incoming, field)) ||
    compareText(canonical(local[field]), canonical(incoming[field]))
  )
}

function latestDefaultClock(local: MergeableRow, incoming: MergeableRow): string | undefined {
  const mine = local.clocks[DEFAULT_CLOCK]
  const theirs = incoming.clocks[DEFAULT_CLOCK]
  if (mine === undefined || theirs === undefined) return mine ?? theirs
  return laterOf(mine, theirs)
}

export function mergeRows(local: MergeableRow, incoming: MergeableRow, fields: readonly string[]): RowMerge {
  const createdAt = earlierOf(local.createdAt, incoming.createdAt)
  const defaultClock = latestDefaultClock(local, incoming)
  const row: MergeableRow = {
    ...local,
    createdAt,
    updatedAt: laterOf(local.updatedAt, incoming.updatedAt),
    clocks: defaultClock === undefined ? {} : { [DEFAULT_CLOCK]: defaultClock },
  }
  let changed = createdAt !== local.createdAt
  let learned = changed || row.updatedAt !== local.updatedAt
  let covered = true
  for (const field of fields) {
    const order = compareFields(local, incoming, field)
    const winner = order >= 0 ? local : incoming
    if (order > 0) covered = false
    if (order < 0) learned = true
    if (order < 0 && !isSameValue(local[field], incoming[field])) changed = true
    row[field] = winner[field] ?? null
    const clock = clockOf(winner, field)
    if (clock !== (defaultClock ?? createdAt)) row.clocks[field] = clock
  }
  return { row, changed, learned, covered }
}
