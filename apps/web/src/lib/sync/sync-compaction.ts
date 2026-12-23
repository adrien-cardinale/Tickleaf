import type { Db } from "@tickleaf/db"
import { estimateSnapshotBytes, sendPendingRows, sendSnapshot } from "./sync-push"
import type { SyncRun } from "./sync-run"
import { clearSyncSetting, readSyncSettings, type SnapshotPlan } from "./sync-settings"
import { deleteLogThrough, SyncError } from "./sync-transport"

const BLOATED_SHARE = 0.5
const MIN_SHRINK_RATIO = 2
const MAX_SNAPSHOT_SHARE = 0.9

async function isBloated({ config, usage }: SyncRun): Promise<boolean> {
  if (!usage || usage.maxBytes <= 0 || usage.usedBytes <= usage.maxBytes * BLOATED_SHARE) return false
  return usage.usedBytes >= (await estimateSnapshotBytes(config)) * MIN_SHRINK_RATIO
}

async function canMakeRoom({ config, usage }: SyncRun): Promise<boolean> {
  if (!usage || usage.maxBytes <= 0) return false
  const snapshotBytes = await estimateSnapshotBytes(config)
  const quotaReached = usage.usedBytes + snapshotBytes > usage.maxBytes
  return quotaReached && snapshotBytes <= usage.maxBytes * MAX_SNAPSHOT_SHARE
}

async function hasUnfinishedCompaction({ config }: SyncRun): Promise<boolean> {
  return (await config.access(readSyncSettings)).compaction !== null
}

async function resumeOrPlanSnapshot(db: Db): Promise<SnapshotPlan> {
  const { compaction, cursor } = await readSyncSettings(db)
  return compaction ?? { through: cursor, lastIds: {} }
}

async function compactLog(run: SyncRun): Promise<void> {
  const plan = await run.config.access(resumeOrPlanSnapshot)
  await sendSnapshot(run, plan)
  await deleteLogThrough(run.config, plan.through)
  await run.config.access((db) => clearSyncSetting(db, "compaction"))
}

export async function compactWhenBloated(run: SyncRun): Promise<void> {
  if (!(await hasUnfinishedCompaction(run)) && !(await isBloated(run))) return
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
    if (!(await hasUnfinishedCompaction(run)) && !(await canMakeRoom(run))) throw error
  }
  await compactLog(run)
  await sendPendingRows(run)
  return { compacted: true }
}
