import type { Db } from "@tickleaf/db"
import { estimateSnapshotBytes, sendPendingRows, sendSnapshot } from "./sync-push"
import type { SyncRun } from "./sync-run"
import { clearSyncSetting, readSyncSettings, type SnapshotPlan } from "./sync-settings"
import type { LogScope } from "./sync-tables"
import { deleteLogThrough, SyncError } from "./sync-transport"

const BLOATED_SHARE = 0.5
const MIN_SHRINK_RATIO = 2
const MAX_SNAPSHOT_SHARE = 0.9

async function isBloated(run: SyncRun): Promise<boolean> {
  const { usage } = run
  if (!usage || usage.maxBytes <= 0 || usage.usedBytes <= usage.maxBytes * BLOATED_SHARE) return false
  return usage.usedBytes >= (await estimateSnapshotBytes(run)) * MIN_SHRINK_RATIO
}

async function canMakeRoom(run: SyncRun): Promise<boolean> {
  const { usage } = run
  if (!usage || usage.maxBytes <= 0) return false
  const snapshotBytes = await estimateSnapshotBytes(run)
  const quotaReached = usage.usedBytes + snapshotBytes > usage.maxBytes
  return quotaReached && snapshotBytes <= usage.maxBytes * MAX_SNAPSHOT_SHARE
}

type Compaction = "forbidden" | "unfinished" | "none"

// A snapshot replaces entries: one written without understanding them all would erase data for the others.
async function compactionOf({ config, scope }: SyncRun): Promise<Compaction> {
  const { compaction, skipped } = await config.access((db) => readSyncSettings(db, scope))
  if (skipped !== null) return "forbidden"
  return compaction === null ? "none" : "unfinished"
}

async function resumeOrPlanSnapshot(db: Db, scope: LogScope): Promise<SnapshotPlan> {
  const { compaction, cursor } = await readSyncSettings(db, scope)
  return compaction ?? { through: cursor, lastIds: {} }
}

async function compactLog(run: SyncRun): Promise<void> {
  const plan = await run.config.access((db) => resumeOrPlanSnapshot(db, run.scope))
  await sendSnapshot(run, plan)
  await deleteLogThrough(run.config, plan.through)
  await run.config.access((db) => clearSyncSetting(db, "compaction", run.scope))
}

export async function compactWhenBloated(run: SyncRun): Promise<void> {
  const compaction = await compactionOf(run)
  if (compaction === "forbidden" || (compaction === "none" && !(await isBloated(run)))) return
  try {
    await compactLog(run)
  } catch (error) {
    if (!(error instanceof SyncError)) throw error
  }
}

export async function pushMakingRoom(run: SyncRun): Promise<{ compacted: boolean }> {
  try {
    await sendPendingRows(run)
    return { compacted: false }
  } catch (error) {
    const isQuotaError = error instanceof SyncError && error.kind === "quota"
    if (!isQuotaError) throw error
    const compaction = await compactionOf(run)
    if (compaction === "forbidden" || (compaction === "none" && !(await canMakeRoom(run)))) throw error
  }
  await compactLog(run)
  await sendPendingRows(run)
  return { compacted: true }
}
