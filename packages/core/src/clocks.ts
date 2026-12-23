import type { FieldClocks } from "./types"

/** Clock of the fields that a row does not list. Rows written before clocks existed only carry this one. */
export const DEFAULT_CLOCK = "*"

/** Clock of a field whose value nobody ever chose: any real change wins over it. */
export const NEVER = "1970-01-01T00:00:00.000Z"

export function clockOf(row: { createdAt: string; clocks: FieldClocks }, field: string): string {
  return row.clocks[field] ?? row.clocks[DEFAULT_CLOCK] ?? row.createdAt
}
