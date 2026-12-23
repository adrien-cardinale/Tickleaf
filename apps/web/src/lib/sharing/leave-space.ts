import type { Db, SpaceRow } from "@tickleaf/db"
import { labels } from "@/lib/labels"
import { nowIso, touched } from "@/lib/services/clock"
import { countPendingRows } from "@/lib/sync/sync-tables"
import type { DbAccess } from "@/lib/sync/sync-transport"
import { revokeAllInvites } from "./invites"
import { dropLeftSpace } from "./left-spaces"
import { farewellOf, ownMemberKeys } from "./member-keys"
import { isFull, LogGoneError, openRemoteLog, type RemoteLog, type SharingRemote } from "./remote-log"
import { ownMemberRow } from "./remote-members"
import { settleSpaces } from "./settle-spaces"
import { purgeSpace, successorOf } from "./space-rows"
import { getSpace, requireSpace, spaceVault } from "./spaces"

/** Leaving now would lose changes that the relay can't take: it needs a second yes. */
export class UnsentChangesError extends Error {}

// More than any log holds: the relay answers, and sends nothing.
const PAST_THE_END = Number.MAX_SAFE_INTEGER

async function isReachable(log: RemoteLog): Promise<boolean> {
  try {
    await log.read(PAST_THE_END)
    return true
  } catch (error) {
    return error instanceof LogGoneError
  }
}

/**
 * Sends what I changed, under the new key if there is one. Returns the space as it is then, or null when that key
 * leaves me out.
 */
async function sendLastChanges(access: DbAccess, remote: SharingRemote, space: SpaceRow): Promise<SpaceRow | null> {
  try {
    await remote.syncSpace?.(space.id)
  } catch (error) {
    // Someone can stop the exchange for good, by filling the log or with an entry that nobody reads.
    if (!(await isReachable(await logOf(remote, space)))) throw error
  }
  const current = await access(async (db) => {
    await settleSpaces(db, remote.masterKey)
    return (await getSpace(db, space.id)) ?? successorOf(db, space)
  })
  return current && current.id !== space.id ? sendLastChanges(access, remote, current) : current
}

async function logOf(remote: SharingRemote, space: SpaceRow): Promise<RemoteLog> {
  return openRemoteLog(remote, space.serverUrl, await spaceVault(space))
}

async function sayFarewell(log: RemoteLog, farewell: Record<string, unknown>): Promise<void> {
  try {
    await log.append({ members: [farewell] }).catch((error) => {
      if (isFull(error)) return log.append({ members: [farewell] }, true)
      throw error
    })
  } catch (error) {
    // Nobody can be told, but nobody has to stay either.
    if (!(error instanceof LogGoneError || isFull(error))) throw error
  }
}

/**
 * Leaves a space: its lists disappear from my devices, and the other members keep everything. They see me go, and
 * the first of their devices to see it changes the key, which I still know. When my last changes can't be sent, it
 * throws UnsentChangesError unless `losingChanges` says that the person knows. Offline, nothing changes.
 */
export async function leaveSpace(
  access: DbAccess,
  remote: SharingRemote,
  spaceId: string,
  { losingChanges = false } = {},
): Promise<void> {
  const known = await access((db) => requireSpace(db, spaceId))
  const space = await sendLastChanges(access, remote, known)
  if (!space) return access((db) => dropLeftSpace(db, known.memberId))
  const unsent = await access((db) => countPendingRows(db, space.id))
  if (unsent > 0 && !losingChanges) throw new UnsentChangesError(labels.share.leaveUnsent)
  const farewell = await access((db) => tombstoneOf(db, remote.masterKey, space))
  if (farewell) await sayFarewell(await logOf(remote, space), farewell)
  await revokeAllInvites(remote, space).catch(() => undefined)
  await access((db) => db.transaction((tx) => purgeSpace(tx, space.id)))
}

async function tombstoneOf(db: Db, masterKey: Uint8Array, space: SpaceRow) {
  const me = await ownMemberRow(db, space)
  if (!me) return null
  const keys = (await ownMemberKeys(db, masterKey)).get(me.id)
  const farewell = keys ? await farewellOf(keys) : null
  const { updatedAt } = touched()
  const clocks = { ...me.clocks, deletedAt: updatedAt, leftFrom: updatedAt, farewell: updatedAt }
  return { ...me, deletedAt: nowIso(), leftFrom: space.id, farewell, updatedAt, clocks }
}
