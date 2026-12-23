import { type Db, type SpaceRow, spaces, tasks } from "@tickleaf/db"
import { and, eq, isNull } from "@tickleaf/db/orm"
import { deriveVault } from "@/lib/crypto/envelope"
import { labels } from "@/lib/labels"
import { touched } from "@/lib/services/clock"
import type { DbAccess } from "@/lib/sync/sync-transport"
import { revokeAllInvites } from "./invites"
import { postToMailboxes, readMailboxes } from "./mailboxes"
import { type MemberKeys, memberIdOf, ownMemberKeys } from "./member-keys"
import { isFull, LogGoneError, openRemoteLog, type RemoteEntry, type RemoteLog, type SharingRemote } from "./remote-log"
import { hasGap, memberRotation, membersIn, ownMemberRow } from "./remote-members"
import { adoptKey, planRotation, type RotationPlan } from "./rotation"
import { clearCut, contradict, forgetRotation, isCut, type Rotation, recordRotation } from "./rotation-notice"
import { settleSpaces } from "./settle-spaces"
import { successorOf } from "./space-rows"
import { getSpace, listMembers, requireSpace, spaceVault } from "./spaces"

const MAX_ATTEMPTS_IN_FULL_LOG = 3

type Peer = { id: string; publicKey: string }
type LogState = { entries: RemoteEntry[]; gone: boolean }
type Outcome = { announced: Rotation } | { lostTo: Rotation }
type Notice = {
  rotation: Rotation
  /** My row on the list of members: the others only follow a member. */
  author: { id: string; row: Record<string, unknown> | null }
  findRotation: (entries: readonly RemoteEntry[]) => Promise<Rotation | null>
}

/** `removedId`: the member who must not get the new key, if they are still on the list. */
export type Renewal = { space: SpaceRow; me: MemberKeys; removedId: string | null }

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

// Someone may have joined or left since the last sync: the log knows before this device does.
function everyone(
  local: readonly (Peer & { deletedAt: string | null; updatedAt: string })[],
  entries: readonly RemoteEntry[],
): Peer[] {
  const known = new Map(local.map((member) => [member.id, member]))
  for (const member of membersIn(entries)) {
    const mine = known.get(member.id)
    if (!mine) known.set(member.id, member)
    else if (member.deletedAt !== null && member.updatedAt > mine.updatedAt) known.delete(member.id)
  }
  return [...known.values()].filter((member) => member.deletedAt === null)
}

// The log orders the announcements: when two members change the key at once, the first entry wins for everybody.
async function announce(log: RemoteLog, entries: readonly RemoteEntry[], notice: Notice, urgent = false) {
  const { rotation, author, findRotation } = notice
  const lastRead = entries.at(-1)?.seq ?? 0
  const isListed = membersIn(entries).some(({ id, deletedAt }) => id === author.id && deletedAt === null)
  if (author.row && (urgent || !isListed)) await log.append({ members: [author.row] }, urgent)
  await log.append({ rotation }, urgent)
  const winner = await findRotation([...entries, ...(await log.read(lastRead))])
  return winner && winner.spaceId !== rotation.spaceId ? { lostTo: winner } : { announced: rotation }
}

/**
 * Someone can fill the log to stay in the space. Its content goes to the new one anyway, so the old entries make room.
 * Those who had not read them see that something is missing, and look in their private mailbox before they follow.
 */
async function announceInFullLog(log: RemoteLog, notice: Notice): Promise<Outcome> {
  for (let attempt = 1; ; attempt += 1) {
    const entries = await log.read()
    const earlier = await notice.findRotation(entries)
    if (earlier) return { lostTo: earlier }
    const lastRead = entries.at(-1)?.seq ?? 0
    if (lastRead > 1) await log.removeThrough(lastRead - 1)
    try {
      return await announce(log, entries, notice, true)
    } catch (error) {
      if (!isFull(error) || attempt === MAX_ATTEMPTS_IN_FULL_LOG) throw error
    }
  }
}

async function announceUnlessGone(log: RemoteLog, { entries, gone }: LogState, notice: Notice): Promise<Outcome> {
  if (gone) return { announced: notice.rotation }
  try {
    return await announce(log, entries, notice).catch((error) => {
      if (isFull(error)) return announceInFullLog(log, notice)
      throw error
    })
  } catch (error) {
    if (error instanceof LogGoneError) return { announced: notice.rotation }
    throw error
  }
}

/** The change of key that came before mine, if any. The person to remove may have left one to be followed instead. */
async function earlierRotation(
  access: DbAccess,
  remote: SharingRemote,
  { space, removedId }: Renewal,
  { entries, gone }: LogState,
): Promise<Rotation | null> {
  const announced = await rotationIn(access, space.id, entries)
  const isUnsure = gone || (await access((db) => isCut(db, space.id)))
  const posted = isUnsure ? await readMailboxes(access, remote, space) : []
  const known = [...(announced ? [announced] : []), ...posted]
  if (!contradict(known)) return known[0] ?? null
  const authors = await Promise.all(known.map(({ from }) => memberIdOf(from)))
  const trusted = known.filter((_, index) => authors[index] !== removedId)
  if (contradict(trusted)) throw new Error(labels.sharing.errors.busy)
  return trusted[0] ?? null
}

async function takeOver(db: Db, { space, removedId }: Renewal, plan: RotationPlan): Promise<SpaceRow> {
  const id = await adoptKey(db, space, plan)
  if (id === null) throw new Error(labels.sharing.errors.spaceNotFound)
  if (removedId === null) return requireSpace(db, id)
  await db
    .update(tasks)
    .set({ assigneeId: null, ...touched() })
    .where(and(eq(tasks.spaceId, id), eq(tasks.assigneeId, removedId), isNull(tasks.completedAt)))
  return requireSpace(db, id)
}

/**
 * Gives the space a new key and a new log. The others receive the key sealed to their public key and move over at
 * their next sync. Returns the renewed space, or the announcement of another member that came first.
 */
export async function rotateKey(
  access: DbAccess,
  remote: SharingRemote,
  renewal: Renewal,
): Promise<{ space: SpaceRow } | { lostTo: Rotation }> {
  const { space, me, removedId } = renewal
  const oldLog = openRemoteLog(remote, space.serverUrl, await spaceVault(space))
  const state = await readState(oldLog)
  const earlier = await earlierRotation(access, remote, renewal, state)
  if (earlier) return { lostTo: earlier }

  const present = everyone(await access((db) => listMembers(db, space.id)), state.entries)
  const others = present.filter((member) => member.id !== removedId && member.id !== me.id)
  const plan = await planRotation(space.id, [me, ...others], me)
  // The new log comes first: if the relay refuses it, nothing was announced and nothing changes.
  const newLog = openRemoteLog(remote, space.serverUrl, await deriveVault(plan.key))
  await newLog.append({})
  const outcome = await announceUnlessGone(oldLog, state, {
    rotation: plan.rotation,
    author: { id: me.id, row: await access((db) => ownMemberRow(db, space)) },
    findRotation: (entries) => rotationIn(access, space.id, entries),
  })
  if ("lostTo" in outcome) {
    await newLog.remove().catch(() => undefined)
    return outcome
  }
  await postToMailboxes(remote, space, me, others, plan.rotation)
  return { space: await access((db) => db.transaction((tx) => takeOver(tx, renewal, plan))) }
}

export async function currentSpace(db: Db, spaceId: string): Promise<SpaceRow> {
  const space = await getSpace(db, spaceId)
  if (space) return space
  const [retired] = await db.select().from(spaces).where(eq(spaces.id, spaceId))
  const successor = retired ? await successorOf(db, retired) : null
  if (!successor) throw new Error(labels.sharing.errors.spaceNotFound)
  return successor
}

/** My keys in a space that I can still change. */
export async function myKeysIn(db: Db, masterKey: Uint8Array, space: SpaceRow): Promise<MemberKeys> {
  const me = (await ownMemberKeys(db, masterKey)).get(space.memberId)
  if (!me) throw new Error(labels.sharing.errors.spaceNotFound)
  return me
}

/** Moves to the key that another member announced before I could announce mine. */
export async function followWinner(
  access: DbAccess,
  remote: SharingRemote,
  space: SpaceRow,
  winner: Rotation,
): Promise<SpaceRow> {
  return access(async (db) => {
    await forgetRotation(db, space.id)
    await recordRotation(db, space.id, winner)
    await clearCut(db, space.id)
    await settleSpaces(db, remote.masterKey)
    return currentSpace(db, space.id)
  })
}

/** Brings the space up to date before its key changes, as far as its log lets it. Returns it under its present id. */
export async function refreshSpace(access: DbAccess, remote: SharingRemote, spaceId: string): Promise<SpaceRow> {
  // Whoever has to go can make the log unreadable. Nothing is lost: every row goes to the new one.
  await remote.syncSpace?.(spaceId).catch(() => undefined)
  await access((db) => settleSpaces(db, remote.masterKey))
  return access((db) => currentSpace(db, spaceId))
}

/** Closes the old log behind the new key: my links to it open nothing any more, and the new one gets every row. */
export async function moveIn(remote: SharingRemote, old: SpaceRow, renewed: SpaceRow): Promise<void> {
  await revokeAllInvites(remote, old).catch(() => undefined)
  await remote.syncSpace?.(renewed.id)
}

/** Changes the key for the same members, unless one of them just did. Returns the space under its new id. */
export async function renewKey(access: DbAccess, remote: SharingRemote, spaceId: string): Promise<SpaceRow> {
  const space = await refreshSpace(access, remote, spaceId)
  if (space.id !== spaceId) return space
  const me = await access((db) => myKeysIn(db, remote.masterKey, space))
  const result = await rotateKey(access, remote, { space, me, removedId: null })
  if ("lostTo" in result) return followWinner(access, remote, space, result.lostTo)
  await moveIn(remote, space, result.space)
  return result.space
}
