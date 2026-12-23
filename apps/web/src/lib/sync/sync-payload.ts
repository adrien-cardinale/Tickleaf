import {
  isRecord,
  PAYLOAD_VERSION,
  payloadHeaderSchema,
  payloadSchema,
  ROW_SCHEMAS,
  type SyncPayload,
} from "./sync-schemas"

export type DecodedPayload =
  /** `partial`: the entry holds data this version ignores, which must stay in the log for the others. */
  { kind: "ok"; payload: SyncPayload; partial: boolean } | { kind: "newer" } | { kind: "invalid" }

const ENTRY_KEYS = new Set(["v", "compatibleFrom", "rotation", ...Object.keys(ROW_SCHEMAS)])
const LOCAL_ROW_KEYS = ["spaceId", "syncVersion"]

function hasUnknownKeys(plain: Record<string, unknown>): boolean {
  if (Object.keys(plain).some((key) => !ENTRY_KEYS.has(key))) return true
  return Object.entries(ROW_SCHEMAS).some(([name, schema]) => {
    const known = new Set([...Object.keys(schema.shape), ...LOCAL_ROW_KEYS])
    const rows = plain[name]
    return Array.isArray(rows) && rows.some((row) => isRecord(row) && Object.keys(row).some((key) => !known.has(key)))
  })
}

type IssuePath = readonly PropertyKey[]

// A newer version may use values unknown here, such as a new repetition unit: the field is read as missing.
function withoutFields(plain: Record<string, unknown>, paths: readonly IssuePath[]): Record<string, unknown> {
  const copy = structuredClone(plain)
  for (const [table, index, field] of paths) {
    const rows = copy[String(table)]
    const row = Array.isArray(rows) ? rows[Number(index)] : undefined
    if (isRecord(row) && field !== undefined) delete row[String(field)]
  }
  return copy
}

function decodeNewer(plain: Record<string, unknown>): DecodedPayload {
  const readable = { ...plain, v: PAYLOAD_VERSION }
  const first = payloadSchema.safeParse(readable)
  if (first.success) return { kind: "ok", payload: first.data, partial: true }
  const paths = first.error.issues.map((issue) => issue.path)
  const second = payloadSchema.safeParse(withoutFields(readable, paths))
  return second.success ? { kind: "ok", payload: second.data, partial: true } : { kind: "newer" }
}

export function decodePayload(plain: unknown): DecodedPayload {
  const header = payloadHeaderSchema.safeParse(plain)
  if (!header.success || !isRecord(plain)) return { kind: "invalid" }
  const { v, compatibleFrom } = header.data
  if (v > PAYLOAD_VERSION) {
    const isReadable = compatibleFrom !== undefined && compatibleFrom <= PAYLOAD_VERSION
    return isReadable ? decodeNewer(plain) : { kind: "newer" }
  }
  const payload = payloadSchema.safeParse(plain)
  if (!payload.success) return { kind: "invalid" }
  // Older versions could only write what we know: some of their keys may be gone since, and need no care.
  return { kind: "ok", payload: payload.data, partial: v === PAYLOAD_VERSION && hasUnknownKeys(plain) }
}
