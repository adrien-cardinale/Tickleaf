import { fromOtherList, type ImportSource } from "@tickleaf/core"
import { PERSONAL_FIELDS } from "@tickleaf/db"
import { sourceKey } from "./source-ids"

type Sourced = { source: ImportSource | null }

/** Key of an imported list, by which its tasks name it. Lists imported by the first versions did not hold it. */
export function listKeyOf({ source }: Sourced): string | null {
  return source ? (source.extra?.list ?? sourceKey(source.id)) : null
}

/** Rows that came from this list at Microsoft, as opposed to those that somebody moved into it: whoever has the list
 * there already has them. A step names its task, not its list. */
export function rowsFromList<Row extends Sourced>(list: Sourced, rows: readonly Row[]): Row[] {
  const key = listKeyOf(list)
  if (key === null) return []
  const isFromList = ({ source }: Row) => source?.extra?.list === key
  const taskKeys = new Set(rows.filter(isFromList).flatMap(({ source }) => (source ? [sourceKey(source.id)] : [])))
  return rows.filter((row) => isFromList(row) || taskKeys.has(row.source?.extra?.task ?? ""))
}

// The importer finds rows by them. They are digests, which tell nothing.
const KEYS: readonly string[] = ["account", "list", "task"]

// A reminder that Tickleaf could not use is kept as text, but it is as personal as the others.
const PERSONAL_EXTRA: readonly string[] = ["reminderDateTime"]

/**
 * The source of a row as the members of a space may read it. What Tickleaf keeps without showing it goes along only when
 * it is common: they have the row at Microsoft as well. Otherwise nobody would know that it left.
 */
export function sourceForSpace<Source extends ImportSource | null>(source: Source, isCommon: boolean): Source {
  if (source === null) return source
  const { extra, settled } = source
  const mayLeave = (name: string) => (isCommon ? !PERSONAL_EXTRA.includes(name) : KEYS.includes(name))
  const isShared = (field: string) => !(PERSONAL_FIELDS as readonly string[]).includes(field)
  return {
    ...source,
    ...(extra ? { extra: only(extra, mayLeave) } : {}),
    ...(settled ? { settled: only(settled, isShared) } : {}),
  }
}

/** Says that a task does not come from the list it is in, without telling which one it comes from. */
export function sourceInList<Source extends ImportSource | null>(source: Source, homeKey: string | null): Source {
  const key = source?.extra?.list
  return key === undefined || key === homeKey ? source : fromOtherList(source)
}

function only<Value>(values: Record<string, Value>, isKept: (name: string) => boolean): Record<string, Value> {
  return Object.fromEntries(Object.entries(values).filter(([name]) => isKept(name)))
}

/** The rows that the other members of a list have at Microsoft as well. */
export function commonRows<Row extends Sourced>(list: Sourced, rows: readonly Row[]): ReadonlySet<Row> {
  return new Set(list.source?.shared ? rowsFromList(list, rows) : [])
}
