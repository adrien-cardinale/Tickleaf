// Rows of a shared list dated from the year 9000 on are dropped (see sync-apply). A member who sends a date just before
// must not push the clock of everything else over that edge: what follows this one still has a thousand years.
const LATEST_USABLE_MS = Date.UTC(8000, 0, 1)

let latestUpdateMs = 0

export function observeUpdate(timestamp: string): void {
  const observed = Date.parse(timestamp)
  if (observed > latestUpdateMs && observed < LATEST_USABLE_MS) latestUpdateMs = observed
}

export function seedUpdateClock(latestUpdate: string | null): void {
  latestUpdateMs = 0
  if (latestUpdate !== null) observeUpdate(latestUpdate)
}

export function nowIso(): string {
  const timestamp = new Date().toISOString()
  observeUpdate(timestamp)
  return timestamp
}

// updatedAt is a logical clock for conflict resolution: it must pass every version already seen,
// even when another device's clock runs ahead. It can therefore differ from completedAt or deletedAt.
export function touched(timestamp: string = nowIso()) {
  observeUpdate(timestamp)
  latestUpdateMs += 1
  return { updatedAt: new Date(latestUpdateMs).toISOString(), syncVersion: null }
}

function uuidFromRandomBytes(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

export function newId(): string {
  return typeof crypto.randomUUID === "function" ? crypto.randomUUID() : uuidFromRandomBytes()
}

/** A new id with the version of another one, which is what tells the files that an import brought. */
export function newIdLike(id: string): string {
  const fresh = newId()
  return `${fresh.slice(0, 14)}${id.charAt(14)}${fresh.slice(15)}`
}

export function deviceTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone
}

/** A timestamp later than every version already seen, and equal to the given one whenever that is enough. */
export function nextStamp(timestamp: string): string {
  latestUpdateMs = Math.max(latestUpdateMs + 1, Date.parse(timestamp))
  return new Date(latestUpdateMs).toISOString()
}
