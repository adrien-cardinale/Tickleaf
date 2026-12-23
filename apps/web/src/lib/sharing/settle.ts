import { type Db, members, type SpaceRow, spaces, syncState, tasks } from "@tickleaf/db"
import { and, eq, inArray, isNotNull } from "@tickleaf/db/orm"
import { nowIso, touched } from "@/lib/services/clock"
import type { DbAccess } from "@/lib/sync/sync-transport"
import { deleteExpiredInvites, revokeAllInvites } from "./invites"
import { readMailboxes } from "./mailboxes"
import { type MemberKeys, ownMemberKeys } from "./member-keys"
import type { SharingRemote } from "./remote-log"
import { nowOf } from "./remote-log"
import { followRotation } from "./rotation"
import {
  clearCut,
  contradict,
  forgetRotation,
  isCut,
  isGone,
  isRotationByMember,
  recordGone,
  recordRotation,
  rotationOf,
} from "./rotation-notice"
import { hasRows, purgeSpace, relabelSpace, successorOf } from "./space-rows"
import { listMembers, listSpaces } from "./spaces"

const MAILBOX_INTERVAL_MS = 60 * 60 * 1000
const INVITE_INTERVAL_MS = 24 * 60 * 60 * 1000

type OwnKeys = ReadonlyMap<string, MemberKeys>

// One of my devices already followed a change of key, or left: the personal log said so before the space did.
async function settleRetiredSpace(db: Db, space: SpaceRow): Promise<string | null> {
  if (!(await hasRows(db, space.id))) return null
  const successor = await successorOf(db, space)
  if (!successor) {
    await purgeSpace(db, space.id)
    return null
  }
  await relabelSpace(db, space.id, successor.id)
  return successor.id
}

async function keepOneMember(db: Db, space: SpaceRow, memberId: string, duplicates: readonly string[]): Promise<void> {
  if (space.memberId !== memberId) {
    await db
      .update(spaces)
      .set({ memberId, ...touched() })
      .where(eq(spaces.id, space.id))
  }
  if (duplicates.length === 0) return
  await db
    .update(tasks)
    .set({ assigneeId: memberId, ...touched() })
    .where(and(eq(tasks.spaceId, space.id), inArray(tasks.assigneeId, duplicates)))
  await db
    .update(members)
    .set({ deletedAt: nowIso(), ...touched() })
    .where(inArray(members.id, duplicates))
}

/** Joining from two devices that had not met yet, or a tampered row: I must appear once, with my real public key. */
async function settleOwnMember(db: Db, space: SpaceRow, ownKeys: OwnKeys): Promise<string | null> {
  const mine = (await listMembers(db, space.id)).filter((member) => ownKeys.has(member.id))
  const [kept, ...duplicates] = mine.sort((a, b) => (a.id < b.id ? -1 : 1))
  if (!kept) return null
  const publicKey = ownKeys.get(kept.id)?.publicKey ?? kept.publicKey
  const isTampered = kept.publicKey !== publicKey
  if (!isTampered && duplicates.length === 0 && space.memberId === kept.id) return null
  if (isTampered) {
    await db
      .update(members)
      .set({ publicKey, ...touched() })
      .where(eq(members.id, kept.id))
  }
  await keepOneMember(
    db,
    space,
    kept.id,
    duplicates.map((member) => member.id),
  )
  return space.id
}

async function settleActiveSpace(db: Db, space: SpaceRow, ownKeys: OwnKeys): Promise<string | null> {
  const rotation = await rotationOf(db, space.id)
  if (rotation && (await isCut(db, space.id))) return null
  return rotation ? followRotation(db, space, rotation, ownKeys) : settleOwnMember(db, space, ownKeys)
}

async function settleSpace(db: Db, space: SpaceRow, ownKeys: OwnKeys): Promise<string | null> {
  try {
    return await db.transaction((tx) =>
      space.deletedAt === null ? settleActiveSpace(tx, space, ownKeys) : settleRetiredSpace(tx, space),
    )
  } catch (error) {
    // Whatever a member wrote there, the other spaces and the personal tasks go on.
    console.error("Espace partagé en échec", space.id, error)
    return null
  }
}

/**
 * Applies what the last sync brought: new keys, spaces left from another device or taken away, my own member rows.
 * Works on the database alone and changes nothing when run again. Returns the ids of the spaces that have rows to send.
 */
export async function settleSpaces(db: Db, masterKey: Uint8Array): Promise<string[]> {
  const known = await db.select().from(spaces)
  if (known.length === 0) return []
  const ownKeys = await ownMemberKeys(db, masterKey)
  const toSync = new Set<string>()
  for (const space of known) {
    const id = await settleSpace(db, space, ownKeys)
    if (id !== null) toSync.add(id)
  }
  return [...toSync]
}

function closedInvitesKey(spaceId: string): string {
  return `invites_closed:${spaceId}`
}

async function hasClosedInvites(db: Db, spaceId: string): Promise<boolean> {
  const rows = await db
    .select()
    .from(syncState)
    .where(eq(syncState.key, closedInvitesKey(spaceId)))
  return rows.length > 0
}

async function recordClosedInvites(db: Db, spaceId: string): Promise<void> {
  await db
    .insert(syncState)
    .values({ key: closedInvitesKey(spaceId), value: "1" })
    .onConflictDoNothing()
}

async function isDue(access: DbAccess, key: string, intervalMs: number, now: Date): Promise<boolean> {
  return access(async (db) => {
    const [row] = await db.select().from(syncState).where(eq(syncState.key, key))
    if (row && Math.abs(now.getTime() - Date.parse(row.value)) < intervalMs) return false
    const value = now.toISOString()
    await db.insert(syncState).values({ key, value }).onConflictDoUpdate({ target: syncState.key, set: { value } })
    return true
  })
}

type SpaceLogState = "readable" | "cut" | "gone"

async function logStateOf(db: Db, spaceId: string): Promise<SpaceLogState> {
  if (await isGone(db, spaceId)) return "gone"
  return (await isCut(db, spaceId)) ? "cut" : "readable"
}

/** Returns whether the space can send its rows again. */
async function lookForNewKey(access: DbAccess, remote: SharingRemote, space: SpaceRow): Promise<boolean> {
  const state = await access((db) => logStateOf(db, space.id))
  const isRoutine = state === "readable"
  if (isRoutine && !(await isDue(access, `mailboxes_read_at:${space.id}`, MAILBOX_INTERVAL_MS, nowOf(remote)))) {
    return false
  }
  const announced = await access(async (db) => ((await isCut(db, space.id)) ? rotationOf(db, space.id) : null))
  const isByMember = announced !== null && (await access((db) => isRotationByMember(db, space.id, announced)))
  const found = [...(isByMember ? [announced] : []), ...(await readMailboxes(access, remote, space))]
  await access((db) =>
    db.transaction(async (tx) => {
      // Two members who contradict each other: better to stop than to send my tasks to someone who was removed. The log
      // stays marked as cut, or the next check would follow what is left of the two.
      if (contradict(found)) return recordGone(tx, space.id)
      if (announced && !isByMember) {
        // Someone who is not a member closed the log and hid what came before, maybe the real change of key.
        await forgetRotation(tx, space.id)
        if (found.length === 0) return recordGone(tx, space.id)
      }
      if (found[0]) await recordRotation(tx, space.id, found[0])
      await clearCut(tx, space.id)
    }),
  )
  return state === "cut" && found.length === 0
}

// The invitations to a space I left, or to the old log of one that changed its key, open nothing any more.
async function closeInvites(access: DbAccess, remote: SharingRemote): Promise<void> {
  const retired = await access((db) => db.select().from(spaces).where(isNotNull(spaces.deletedAt)))
  for (const space of retired) {
    const isClosed = await access((db) => hasClosedInvites(db, space.id))
    if (isClosed) continue
    await revokeAllInvites(remote, space)
    await access((db) => recordClosedInvites(db, space.id))
  }
}

/**
 * The part that needs the network: finds the new key of a space whose log was deleted or cut short, and deletes the
 * invitations that expired. Failures are tried again later. Returns the ids of the spaces that have rows to send.
 */
export async function maintainSpaces(access: DbAccess, remote: SharingRemote): Promise<string[]> {
  const toSync = new Set<string>()
  for (const space of await access(listSpaces)) {
    try {
      if (await lookForNewKey(access, remote, space)) toSync.add(space.id)
      if (await isDue(access, `invites_checked_at:${space.id}`, INVITE_INTERVAL_MS, nowOf(remote))) {
        await deleteExpiredInvites(remote, space)
      }
    } catch {}
  }
  await closeInvites(access, remote).catch(() => undefined)
  for (const id of await access((db) => settleSpaces(db, remote.masterKey))) toSync.add(id)
  return [...toSync]
}
