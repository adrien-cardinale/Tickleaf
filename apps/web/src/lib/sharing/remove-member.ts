import { type Db, members, type SpaceRow, spaces, tasks } from "@tickleaf/db"
import { and, eq, isNull } from "@tickleaf/db/orm"
import { deriveVault } from "@/lib/crypto/envelope"
import { labels } from "@/lib/labels"
import { touched } from "@/lib/services/clock"
import type { DbAccess } from "@/lib/sync/sync-transport"
import { revokeAllInvites } from "./invites"
import { postToMailboxes, readMailboxes } from "./mailboxes"
import { type MemberKeys, memberIdOf, ownMemberKeys } from "./member-keys"
import { LogGoneError, openRemoteLog, type RemoteEntry, type RemoteLog, type SharingRemote } from "./remote-log"
import { hasGap, memberRotation, membersIn } from "./remote-members"
import { adoptKey, planRotation, type RotationPlan } from "./rotation"
import { clearCut, contradict, forgetRotation, isCut, type Rotation, recordRotation } from "./rotation-notice"
import { settleSpaces } from "./settle"
import { successorOf } from "./space-rows"
import { getSpace, listMembers, requireSpace, spaceVault } from "./spaces"

const MAX_ATTEMPTS = 4

type Peer = { id: string; publicKey: string }
type LogState = { entries: RemoteEntry[]; gone: boolean }
type FindRotation = (entries: readonly RemoteEntry[]) => Promise<Rotation | null>
type Outcome = { announced: Rotation } | { lostTo: Rotation }

async function readState(log: RemoteLog): Promise<LogState> {
  try {
    return { entries: await log.read(), gone: false }
  } catch (error) {
    if (error instanceof LogGoneError) return { entries: [], gone: true }
    throw error
  }
}

async function rotationIn(
  access: DbAccess,
  spaceId: string,
  entries: readonly RemoteEntry[],
): Promise<Rotation | null> {
  const known = hasGap(entries) ? await access((db) => listMembers(db, spaceId)) : []
  return memberRotation(entries, new Set(known.map(({ id }) => id)))
}

// Someone may have joined since the last sync: the log knows them before this device does.
function everyone(local: readonly (Peer & { deletedAt: string | null })[], entries: readonly RemoteEntry[]): Peer[] {
  const known = new Map(local.map((member) => [member.id, member]))
  for (const member of membersIn(entries)) if (!known.has(member.id)) known.set(member.id, member)
  return [...known.values()].filter((member) => member.deletedAt === null)
}

// The log orders the announcements: when two members change the key at once, the first entry wins for everybody.
async function announce(
  log: RemoteLog,
  entries: readonly RemoteEntry[],
  rotation: Rotation,
  findRotation: FindRotation,
): Promise<Outcome> {
  const lastRead = entries.at(-1)?.seq ?? 0
  await log.append({ rotation })
  const winner = await findRotation([...entries, ...(await log.read(lastRead))])
  return winner && winner.spaceId !== rotation.spaceId ? { lostTo: winner } : { announced: rotation }
}

async function announceUnlessGone(
  log: RemoteLog,
  { entries, gone }: LogState,
  rotation: Rotation,
  findRotation: FindRotation,
): Promise<Outcome> {
  if (gone) return { announced: rotation }
  try {
    return await announce(log, entries, rotation, findRotation)
  } catch (error) {
    if (error instanceof LogGoneError) return { announced: rotation }
    throw error
  }
}

async function takeOver(db: Db, space: SpaceRow, plan: RotationPlan, removedId: string): Promise<SpaceRow> {
  const id = await adoptKey(db, space, plan)
  if (id === null) throw new Error(labels.sharing.errors.spaceNotFound)
  await db
    .update(tasks)
    .set({ assigneeId: null, ...touched() })
    .where(and(eq(tasks.spaceId, id), eq(tasks.assigneeId, removedId), isNull(tasks.completedAt)))
  return requireSpace(db, id)
}

/** The change of key that came before mine, if any. The person to remove may have left one to be followed instead. */
async function earlierRotation(
  access: DbAccess,
  remote: SharingRemote,
  { space, memberId }: Removal,
  { entries, gone }: LogState,
): Promise<Rotation | null> {
  const announced = await rotationIn(access, space.id, entries)
  const isUnsure = gone || (await access((db) => isCut(db, space.id)))
  const posted = isUnsure ? await readMailboxes(access, remote, space) : []
  const known = [...(announced ? [announced] : []), ...posted]
  if (!contradict(known)) return known[0] ?? null
  const authors = await Promise.all(known.map(({ from }) => memberIdOf(from)))
  const trusted = known.filter((_, index) => authors[index] !== memberId)
  if (contradict(trusted)) throw new Error(labels.sharing.errors.busy)
  return trusted[0] ?? null
}

type Removal = { space: SpaceRow; me: MemberKeys; memberId: string }

/** Returns the renewed space, or the announcement of another member that came first. */
async function rotateWithout(
  access: DbAccess,
  remote: SharingRemote,
  { space, me, memberId }: Removal,
): Promise<{ space: SpaceRow } | { lostTo: Rotation }> {
  const oldLog = openRemoteLog(remote, space.serverUrl, await spaceVault(space))
  const state = await readState(oldLog)
  const earlier = await earlierRotation(access, remote, { space, me, memberId }, state)
  if (earlier) return { lostTo: earlier }

  const present = everyone(await access((db) => listMembers(db, space.id)), state.entries)
  const others = present.filter((member) => member.id !== memberId && member.id !== me.id)
  const plan = await planRotation(space.id, [me, ...others], me)
  // The new log comes first: if the relay refuses it, nothing was announced and nothing changes.
  const newLog = openRemoteLog(remote, space.serverUrl, await deriveVault(plan.key))
  await newLog.append({})
  const outcome = await announceUnlessGone(oldLog, state, plan.rotation, (entries) =>
    rotationIn(access, space.id, entries),
  )
  if ("lostTo" in outcome) {
    await newLog.remove().catch(() => undefined)
    return outcome
  }
  await postToMailboxes(remote, space, me, others, plan.rotation)
  return { space: await access((db) => db.transaction((tx) => takeOver(tx, space, plan, memberId))) }
}

async function prepareRemoval(db: Db, masterKey: Uint8Array, spaceId: string, memberId: string): Promise<Removal> {
  const space = await requireSpace(db, spaceId)
  const me = (await ownMemberKeys(db, masterKey)).get(space.memberId)
  if (!me) throw new Error(labels.sharing.errors.spaceNotFound)
  if (me.id === memberId) throw new Error(labels.sharing.errors.ownRemoval)
  const [target] = await db
    .select({ id: members.id })
    .from(members)
    .where(and(eq(members.id, memberId), eq(members.spaceId, spaceId)))
  if (!target) throw new Error(labels.sharing.errors.memberNotFound)
  return { space, me, memberId }
}

async function isListed(db: Db, spaceId: string, memberId: string): Promise<boolean> {
  return (await listMembers(db, spaceId)).some((member) => member.id === memberId)
}

async function currentSpace(db: Db, spaceId: string): Promise<SpaceRow> {
  const space = await getSpace(db, spaceId)
  if (space) return space
  const [retired] = await db.select().from(spaces).where(eq(spaces.id, spaceId))
  const successor = retired ? await successorOf(db, retired) : null
  if (!successor) throw new Error(labels.sharing.errors.spaceNotFound)
  return successor
}

async function followWinner(access: DbAccess, remote: SharingRemote, space: SpaceRow, winner: Rotation) {
  return access(async (db) => {
    await forgetRotation(db, space.id)
    await recordRotation(db, space.id, winner)
    await clearCut(db, space.id)
    await settleSpaces(db, remote.masterKey)
    return currentSpace(db, space.id)
  })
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
    const result = await rotateWithout(access, remote, removal)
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
