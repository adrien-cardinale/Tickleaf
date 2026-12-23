import { type Db, members, type SpaceRow } from "@tickleaf/db"
import { eq } from "@tickleaf/db/orm"
import { nowIso, touched } from "@/lib/services/clock"
import type { DbAccess } from "@/lib/sync/sync-transport"
import { revokeAllInvites } from "./invites"
import { LogGoneError, openRemoteLog, type SharingRemote } from "./remote-log"
import { purgeSpace } from "./space-rows"
import { requireSpace, spaceVault } from "./spaces"

/**
 * Leaves a space: its lists disappear from my devices, and the other members keep everything. They see me go, but the
 * key I had still opens the space until one of them removes me with removeMember, which changes it.
 */
export async function leaveSpace(access: DbAccess, remote: SharingRemote, spaceId: string): Promise<void> {
  const space = await access((db) => requireSpace(db, spaceId))
  await remote.syncSpace?.(spaceId)
  const farewell = await access((db) => tombstoneOf(db, space))
  try {
    if (farewell) await openRemoteLog(remote, space.serverUrl, await spaceVault(space)).append({ members: [farewell] })
  } catch (error) {
    if (!(error instanceof LogGoneError)) throw error
  }
  await revokeAllInvites(remote, space).catch(() => undefined)
  await access((db) => db.transaction((tx) => purgeSpace(tx, spaceId)))
}

async function tombstoneOf(db: Db, space: SpaceRow) {
  const [me] = await db.select().from(members).where(eq(members.id, space.memberId))
  if (!me) return null
  const { syncVersion: _, ...row } = me
  const { updatedAt } = touched()
  return { ...row, deletedAt: nowIso(), updatedAt, clocks: { ...me.clocks, deletedAt: updatedAt } }
}
