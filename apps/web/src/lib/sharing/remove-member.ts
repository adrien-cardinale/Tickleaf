import { type Db, members, type SpaceRow } from "@tickleaf/db"
import { and, eq } from "@tickleaf/db/orm"
import { labels } from "@/lib/labels"
import type { DbAccess } from "@/lib/sync/sync-transport"
import { revokeAllInvites } from "./invites"
import type { SharingRemote } from "./remote-log"
import { currentSpace, followWinner, myKeysIn, type Renewal, rotateKey } from "./renew-key"
import { settleSpaces } from "./settle"
import { listMembers, requireSpace } from "./spaces"

const MAX_ATTEMPTS = 4

async function prepareRemoval(db: Db, masterKey: Uint8Array, spaceId: string, memberId: string): Promise<Renewal> {
  const space = await requireSpace(db, spaceId)
  const me = await myKeysIn(db, masterKey, space)
  if (me.id === memberId) throw new Error(labels.sharing.errors.ownRemoval)
  const [target] = await db
    .select({ id: members.id })
    .from(members)
    .where(and(eq(members.id, memberId), eq(members.spaceId, spaceId)))
  if (!target) throw new Error(labels.sharing.errors.memberNotFound)
  return { space, me, removedId: memberId }
}

async function isListed(db: Db, spaceId: string, memberId: string): Promise<boolean> {
  return (await listMembers(db, spaceId)).some((member) => member.id === memberId)
}

/**
 * Removes someone by giving the space a new key and a new log. The others receive the key sealed to their public key
 * and move over at their next sync; the one who leaves keeps what they had already read, and nothing after that.
 * Also works for someone who left on their own. Returns the space under its new id.
 */
export async function removeMember(
  access: DbAccess,
  remote: SharingRemote,
  spaceId: string,
  memberId: string,
): Promise<SpaceRow> {
  let currentId = spaceId
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    // Whoever has to go can make the log unreadable. Nothing is lost: every row goes to the new one.
    await remote.syncSpace?.(currentId).catch(() => undefined)
    await access((db) => settleSpaces(db, remote.masterKey))
    const current = await access((db) => currentSpace(db, currentId))
    const hasMoved = current.id !== currentId
    currentId = current.id
    if (hasMoved && !(await access((db) => isListed(db, current.id, memberId)))) return current
    const removal = await access((db) => prepareRemoval(db, remote.masterKey, currentId, memberId))
    const result = await rotateKey(access, remote, removal)
    if ("space" in result) {
      await revokeAllInvites(remote, removal.space).catch(() => undefined)
      await remote.syncSpace?.(result.space.id)
      return result.space
    }
    const followed = await followWinner(access, remote, removal.space, result.lostTo)
    if (!(await access((db) => isListed(db, followed.id, memberId)))) return followed
    currentId = followed.id
  }
  throw new Error(labels.sharing.errors.busy)
}
