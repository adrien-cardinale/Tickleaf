import type { Db, SpaceRow } from "@tickleaf/db"
import { nowIso, touched } from "@/lib/services/clock"
import type { DbAccess } from "@/lib/sync/sync-transport"
import { revokeAllInvites } from "./invites"
import { LogGoneError, openRemoteLog, type SharingRemote } from "./remote-log"
import { ownMemberRow } from "./remote-members"
import { purgeSpace } from "./space-rows"
import { requireSpace, spaceVault } from "./spaces"

/**
 * Leaves a space: its lists disappear from my devices, and the other members keep everything. They see me go, and
 * the first of their devices to see it changes the key, which I still know.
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
  const me = await ownMemberRow(db, space)
  if (!me) return null
  const { updatedAt } = touched()
  const clocks = { ...me.clocks, deletedAt: updatedAt, leftFrom: updatedAt }
  return { ...me, deletedAt: nowIso(), leftFrom: space.id, updatedAt, clocks }
}
