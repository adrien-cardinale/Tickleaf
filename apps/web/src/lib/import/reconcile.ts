import { DEFAULT_CLOCK, type FieldClocks, type ImportSource } from "@tickleaf/core"

type JsonObject = Record<string, unknown>

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null
}

/** Whatever the order of the keys: a row that came through sync has them in another order. */
export function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (!isObject(a) || !isObject(b) || Array.isArray(a) !== Array.isArray(b)) return false
  const keys = new Set([...Object.keys(a), ...Object.keys(b)])
  return [...keys].every((key) => sameValue(a[key], b[key]))
}

export type ImportedRow = {
  updatedAt: string
  deletedAt: string | null
  source: ImportSource | null
  clocks: FieldClocks
}

/** imported: the clock of what comes from this reading. kept: just after, for what the person changed since. */
export type ImportStamps = { imported: string; kept: string }

/** Fields that only make sense together: changing one in Tickleaf keeps them all. */
const FIELD_GROUPS: readonly (readonly string[])[] = [["due", "dueTime", "dueTimeZone"]]

/** Later than every clock: something was changed without saying which field, so all of them count. */
function hasUnnamedChange(row: ImportedRow, importedAt: string): boolean {
  return row.updatedAt > Object.values(row.clocks).reduce(latest, importedAt)
}

function changedSinceImport(row: ImportedRow, field: string): boolean {
  const importedAt = row.source?.importedAt
  if (importedAt === undefined || hasUnnamedChange(row, importedAt)) return true
  return (row.clocks[field] ?? row.clocks[DEFAULT_CLOCK] ?? importedAt) > importedAt
}

export function wasChangedInTickleaf(row: ImportedRow, field: string): boolean {
  const group = FIELD_GROUPS.find((fields) => fields.includes(field)) ?? [field]
  return group.some((name) => changedSinceImport(row, name))
}

/**
 * Its position does not count, as moving one row rewrites its neighbours. Neither does the parent of a row that is still
 * where it was imported: sharing a list copies its rows under new ids, which changes the parent of each.
 */
export function wasTouchedInTickleaf(row: ImportedRow, parentField?: "projectId" | "parentId"): boolean {
  const importedAt = row.source?.importedAt
  if (importedAt === undefined || hasUnnamedChange(row, importedAt)) return true
  return Object.entries(row.clocks).some(
    ([field, clock]) => clock > importedAt && field !== "position" && field !== parentField,
  )
}

export type RowUpdate<Values> = {
  changes: (Partial<Values> & RowStamp) | null
  /** Fields where the person's change stays, though Microsoft has something else. */
  kept: string[]
}

type RowStamp = {
  source: ImportSource
  clocks: FieldClocks
  updatedAt: string
  syncVersion: null
  deletedAt: string | null
}

function sameSource(a: ImportSource | null, b: ImportSource): boolean {
  return sameValue({ ...a, importedAt: "" }, { ...b, importedAt: "" })
}

function latest(a: string, b: string | undefined): string {
  return b !== undefined && b > a ? b : a
}

function clocksFor(fields: readonly string[], clock: string): FieldClocks {
  return Object.fromEntries(fields.map((field) => [field, clock]))
}

export type UpdateOptions = {
  stamps: ImportStamps
  /** Writes the new reading date even if nothing else changed. */
  alwaysStamp?: boolean
  /** Fields known to be changed in Tickleaf by other means than their clock. */
  changedApart?: readonly string[]
}

/**
 * Brings a row up to date with a new reading. A field changed in Tickleaf since the last one stays, and its clock moves
 * past the new reading: without that, the next import would take it for an untouched one.
 */
export function updateRow<Values extends JsonObject>(
  row: ImportedRow & Values,
  incoming: Values,
  source: ImportSource,
  { stamps, alwaysStamp = false, changedApart = [] }: UpdateOptions,
): RowUpdate<Values> {
  const differing = Object.keys(incoming).filter((field) => !sameValue(row[field], incoming[field]))
  const kept = differing.filter((field) => changedApart.includes(field) || wasChangedInTickleaf(row, field))
  const changed = differing.filter((field) => !kept.includes(field))
  if (changed.length === 0 && !alwaysStamp && sameSource(row.source, source)) return { changes: null, kept }
  const keptClocks = Object.fromEntries(kept.map((field) => [field, latest(stamps.kept, row.clocks[field])]))
  const values = Object.fromEntries(changed.map((field) => [field, incoming[field]])) as Partial<Values>
  const clocks = { ...row.clocks, ...clocksFor([...changed, "source"], stamps.imported), ...keptClocks }
  const updatedAt = Object.values(keptClocks).reduce(latest, latest(stamps.imported, row.updatedAt))
  const stamp: RowStamp = { source, clocks, updatedAt, syncVersion: null, deletedAt: row.deletedAt }
  return { changes: { ...values, ...stamp }, kept }
}

/** Brings back a deleted row as Microsoft has it. */
export function reviveRow<Values extends JsonObject>(
  row: ImportedRow,
  incoming: Values,
  source: ImportSource,
  { imported }: ImportStamps,
): Values & RowStamp {
  const clocks = { ...row.clocks, ...clocksFor([...Object.keys(incoming), "source", "deletedAt"], imported) }
  return { ...incoming, source, clocks, updatedAt: latest(imported, row.updatedAt), syncVersion: null, deletedAt: null }
}

/** A deleted task comes back only if it changed at Microsoft after that. */
export function changedAfterDeletion(row: ImportedRow, source: ImportSource): boolean {
  return row.deletedAt !== null && source.updatedAt !== undefined && source.updatedAt > row.deletedAt
}
