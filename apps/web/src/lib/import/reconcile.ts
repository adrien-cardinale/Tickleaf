import { DEFAULT_CLOCK, type FieldClocks, type ImportSource, type SettledValue, stampOf } from "@tickleaf/core"
import { PERSONAL_FIELDS } from "@tickleaf/db"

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
  createdAt: string
  updatedAt: string
  deletedAt: string | null
  source: ImportSource | null
  clocks: FieldClocks
}

/** imported: the clock of what comes from this reading. kept: just after, for what the person changed since. */
export type ImportStamps = { imported: string; kept: string }

/** Fields that only make sense together: changing one in Tickleaf keeps them all. */
const FIELD_GROUPS: readonly (readonly string[])[] = [["due", "dueTime", "dueTimeZone"]]

/**
 * Later than every clock: something was changed without saying which field, so all of them count. Not in a merged row,
 * where the merge itself leaves such a date.
 */
function hasUnnamedChange(row: ImportedRow, importedAt: string): boolean {
  return row.source?.mergedSince === undefined && row.updatedAt > Object.values(row.clocks).reduce(latest, importedAt)
}

function changedSinceImport(row: ImportedRow, field: string): boolean {
  const importedAt = row.source?.importedAt
  if (importedAt === undefined || hasUnnamedChange(row, importedAt)) return true
  return stampOf(row, field).edited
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
  const ignored = ["position", "source", parentField]
  return Object.keys(row.clocks).some((field) => !ignored.includes(field) && stampOf(row, field).edited)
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

/** Null when what is inside could not be read this time: the last full reading still counts. */
function withLastFullRead(source: ImportSource, last: ImportSource | null): ImportSource {
  if (source.fullReadAt !== null || last === null) return source
  return { ...source, fullReadAt: last.fullReadAt === undefined ? last.importedAt : last.fullReadAt }
}

/** A merged row never has the same: it is written again, as what the merge added counts from this reading on. */
function sameSource(known: ImportSource | null, read: ImportSource): boolean {
  const completesIt = read.fullReadAt === undefined && known?.fullReadAt !== undefined
  return !completesIt && sameValue(comparable(known), comparable(read))
}

function comparable(source: ImportSource | null): object {
  return { ...source, importedAt: undefined, fullReadAt: undefined, settled: undefined }
}

/** What was changed in Tickleaf and that Microsoft does not give: its clock is about to be older than the reading. */
function settledEdits(row: ImportedRow, given: readonly string[]): Record<string, SettledValue> | undefined {
  const edits = Object.entries(row.clocks).flatMap(([field, clock]) => {
    const isApart =
      field === DEFAULT_CLOCK || field === "source" || (PERSONAL_FIELDS as readonly string[]).includes(field)
    if (isApart || given.includes(field)) return []
    const { edited, at } = stampOf(row, field)
    return edited ? [[field, { clock, editedAt: new Date(at).toISOString() }] as const] : []
  })
  return edits.length > 0 ? Object.fromEntries(edits) : undefined
}

function sourceFor(row: ImportedRow, given: readonly string[], source: ImportSource): ImportSource {
  const settled = settledEdits(row, given)
  const complete = withLastFullRead(source, row.source)
  return settled ? { ...complete, settled } : complete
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
  const complete = sourceFor(row, Object.keys(incoming), source)
  const stamp: RowStamp = { source: complete, clocks, updatedAt, syncVersion: null, deletedAt: row.deletedAt }
  return { changes: { ...values, ...stamp }, kept }
}

/** Brings back a deleted row as Microsoft has it. */
export function reviveRow<Values extends JsonObject>(
  row: ImportedRow,
  incoming: Values,
  source: ImportSource,
  { imported }: ImportStamps,
): Values & RowStamp {
  const given = [...Object.keys(incoming), "deletedAt"]
  const clocks = { ...row.clocks, ...clocksFor([...given, "source"], imported) }
  return {
    ...incoming,
    source: sourceFor(row, given, source),
    clocks,
    updatedAt: latest(imported, row.updatedAt),
    syncVersion: null,
    deletedAt: null,
  }
}

/** A deleted task comes back only if it changed at Microsoft after that. */
export function changedAfterDeletion(row: ImportedRow, source: ImportSource): boolean {
  return row.deletedAt !== null && source.updatedAt !== undefined && source.updatedAt > row.deletedAt
}
