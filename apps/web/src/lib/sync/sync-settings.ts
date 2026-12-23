import { type Db, syncState } from "@tickleaf/db"
import { eq, inArray } from "@tickleaf/db/orm"
import { z } from "zod"
import { type LogScope, PERSONAL_LOG } from "./sync-tables"

const SYNC_STATE_KEYS = {
  cursor: "cursor",
  lastAt: "last_at",
  logId: "log_id",
  compaction: "compaction",
  skipped: "skipped",
  repairs: "repairs",
} as const

type SyncStateName = keyof typeof SYNC_STATE_KEYS

const snapshotPlanSchema = z.object({
  through: z.number().int().min(0),
  lastIds: z.record(z.string(), z.string()),
})

export type SnapshotPlan = z.infer<typeof snapshotPlanSchema>

export type SyncSettings = {
  cursor: number
  lastAt: string | null
  logId: string | null
  compaction: SnapshotPlan | null
  /** Payload version of the app when it read entries holding data it could not store. */
  skipped: number | null
  /** Merged lists that received changes and remain to be put in order. */
  repairs: string[]
}

/** Every key of a space ends with `:<space id>`: leaving the space deletes them all at once. */
function stateKey(name: SyncStateName, scope: LogScope): string {
  return scope === PERSONAL_LOG ? SYNC_STATE_KEYS[name] : `${SYNC_STATE_KEYS[name]}:${scope}`
}

function parseSnapshotPlan(text: string | undefined): SnapshotPlan | null {
  if (text === undefined) return null
  try {
    return snapshotPlanSchema.parse(JSON.parse(text))
  } catch {
    return null
  }
}

function parseIds(text: string | undefined): string[] {
  if (text === undefined) return []
  try {
    return z.array(z.string()).parse(JSON.parse(text))
  } catch {
    return []
  }
}

export async function readSyncSettings(db: Db, scope: LogScope = PERSONAL_LOG): Promise<SyncSettings> {
  const names = Object.keys(SYNC_STATE_KEYS) as SyncStateName[]
  const rows = await db
    .select()
    .from(syncState)
    .where(
      inArray(
        syncState.key,
        names.map((name) => stateKey(name, scope)),
      ),
    )
  const values = new Map(rows.map((row) => [row.key, row.value]))
  const read = (name: SyncStateName) => values.get(stateKey(name, scope))
  return {
    cursor: Number(read("cursor") ?? 0) || 0,
    lastAt: read("lastAt") ?? null,
    logId: read("logId") ?? null,
    compaction: parseSnapshotPlan(read("compaction")),
    skipped: Number(read("skipped") ?? 0) || null,
    repairs: parseIds(read("repairs")),
  }
}

export async function writeSyncSetting(
  db: Db,
  name: SyncStateName,
  value: string | number,
  scope: LogScope = PERSONAL_LOG,
): Promise<void> {
  const text = String(value)
  await db
    .insert(syncState)
    .values({ key: stateKey(name, scope), value: text })
    .onConflictDoUpdate({ target: syncState.key, set: { value: text } })
}

export async function clearSyncSetting(db: Db, name: SyncStateName, scope: LogScope = PERSONAL_LOG): Promise<void> {
  await db.delete(syncState).where(eq(syncState.key, stateKey(name, scope)))
}
