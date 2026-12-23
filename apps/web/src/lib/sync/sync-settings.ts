import { type Db, syncState } from "@tickleaf/db"
import { eq, inArray } from "@tickleaf/db/orm"
import { z } from "zod"

const SYNC_STATE_KEYS = {
  cursor: "cursor",
  lastAt: "last_at",
  logId: "log_id",
  compaction: "compaction",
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
}

function parseSnapshotPlan(text: string | undefined): SnapshotPlan | null {
  if (text === undefined) return null
  try {
    return snapshotPlanSchema.parse(JSON.parse(text))
  } catch {
    return null
  }
}

export async function readSyncSettings(db: Db): Promise<SyncSettings> {
  const rows = await db
    .select()
    .from(syncState)
    .where(inArray(syncState.key, Object.values(SYNC_STATE_KEYS)))
  const values = new Map(rows.map((row) => [row.key, row.value]))
  return {
    cursor: Number(values.get(SYNC_STATE_KEYS.cursor) ?? 0) || 0,
    lastAt: values.get(SYNC_STATE_KEYS.lastAt) ?? null,
    logId: values.get(SYNC_STATE_KEYS.logId) ?? null,
    compaction: parseSnapshotPlan(values.get(SYNC_STATE_KEYS.compaction)),
  }
}

export async function writeSyncSetting(db: Db, name: SyncStateName, value: string | number): Promise<void> {
  const text = String(value)
  await db
    .insert(syncState)
    .values({ key: SYNC_STATE_KEYS[name], value: text })
    .onConflictDoUpdate({ target: syncState.key, set: { value: text } })
}

export async function clearSyncSetting(db: Db, name: SyncStateName): Promise<void> {
  await db.delete(syncState).where(eq(syncState.key, SYNC_STATE_KEYS[name]))
}
