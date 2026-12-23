import { type Db, type SpaceRow, spaces } from "@tickleaf/db"
import { and, asc, eq, isNull } from "@tickleaf/db/orm"
import { deriveVault, fromBase64, type Vault } from "@/lib/crypto/envelope"
import { labels } from "@/lib/labels"
import { normalizeServerUrl } from "./server-url"
import { isLogClosed, type SyncReport, synchronize } from "./sync-client"
import { EMPTY_REPORT } from "./sync-run"
import type { LogScope } from "./sync-tables"
import { type SyncConfig, SyncError } from "./sync-transport"

export type PersonalLog = { serverUrl: string; vault: Vault }

/** What every log shares. `personal` is null when the account has no relay: its spaces still have theirs. */
export type SyncBase = Omit<SyncConfig, "serverUrl" | "vault" | "spaceId" | "sponsor"> & {
  personal: PersonalLog | null
}

export type LogOutcome = { scope: LogScope } & ({ ok: true; report: SyncReport } | { ok: false; error: unknown })

const KEY_BYTES = 32
const vaults = new Map<string, Vault>()

function readSpaceKey(text: string): Uint8Array {
  try {
    const key = fromBase64(text.replaceAll("-", "+").replaceAll("_", "/"))
    if (key.length === KEY_BYTES) return key
  } catch {}
  throw new SyncError(labels.errors.invalidKey, "unreadable")
}

async function vaultOf({ key }: SpaceRow): Promise<Vault> {
  const vault = vaults.get(key) ?? (await deriveVault(readSpaceKey(key)))
  vaults.set(key, vault)
  return vault
}

/** Spaces whose log is still followed: neither left, nor moved to a new key, nor deleted from their relay. */
export async function listActiveSpaces(db: Db): Promise<SpaceRow[]> {
  const rows = await db.select().from(spaces).where(isNull(spaces.deletedAt)).orderBy(asc(spaces.id))
  const active: SpaceRow[] = []
  for (const space of rows) if (!(await isLogClosed(db, space.id))) active.push(space)
  return active
}

/** The web app reaches the relay that serves it with an empty address, which means nothing to anyone else. */
export function absoluteServerUrl(serverUrl: string): string {
  if (serverUrl !== "") return normalizeServerUrl(serverUrl)
  return typeof location === "undefined" ? serverUrl : location.origin
}

// The secret of the personal account must only ever reach its own relay.
function sponsorFor({ personal }: SyncBase, space: SpaceRow): Vault | undefined {
  if (!personal || absoluteServerUrl(personal.serverUrl) !== absoluteServerUrl(space.serverUrl)) return undefined
  return personal.vault
}

export async function spaceSyncConfig(base: SyncBase, space: SpaceRow): Promise<SyncConfig> {
  const { personal: _, ...shared } = base
  return {
    ...shared,
    spaceId: space.id,
    serverUrl: normalizeServerUrl(space.serverUrl),
    vault: await vaultOf(space),
    sponsor: sponsorFor(base, space),
  }
}

async function findSpace(db: Db, spaceId: string): Promise<SpaceRow | null> {
  const [space] = await db
    .select()
    .from(spaces)
    .where(and(eq(spaces.id, spaceId), isNull(spaces.deletedAt)))
  return space ?? null
}

/** Null when there is nothing to synchronize with: no relay, or a space that was left. */
export async function logSyncConfig(base: SyncBase, scope: LogScope): Promise<SyncConfig | null> {
  if (scope === null) {
    const { personal, ...shared } = base
    return personal && { ...shared, ...personal }
  }
  const space = await base.access((db) => findSpace(db, scope))
  return space && spaceSyncConfig(base, space)
}

export async function synchronizeLog(base: SyncBase, scope: LogScope): Promise<SyncReport> {
  const config = await logSyncConfig(base, scope)
  return config ? synchronize(config) : EMPTY_REPORT
}

export function synchronizeSpace(base: SyncBase, spaceId: string): Promise<SyncReport> {
  return synchronizeLog(base, spaceId)
}

export async function outcomeOf(scope: LogScope, work: Promise<SyncReport>): Promise<LogOutcome> {
  try {
    return { scope, ok: true, report: await work }
  } catch (error) {
    return { scope, ok: false, error }
  }
}
