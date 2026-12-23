import { type Db, type SpaceRow, spaces, syncState } from "@tickleaf/db"
import { eq, isNotNull } from "@tickleaf/db/orm"
import { type DbAccess, SyncError } from "@/lib/sync/sync-transport"
import { mustChangeKey } from "./departures"
import { deleteExpiredInvites, revokeAllInvites } from "./invites"
import { readMailboxes } from "./mailboxes"
import type { SharingRemote } from "./remote-log"
import { nowOf } from "./remote-log"
import { renewKey } from "./renew-key"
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
import { settleSpaces } from "./settle-spaces"
import { listSpaces } from "./spaces"

export { settleSpaces } from "./settle-spaces"

const MAILBOX_INTERVAL_MS = 60 * 60 * 1000
const INVITE_INTERVAL_MS = 24 * 60 * 60 * 1000
const KEY_CHANGE_INTERVAL_MS = 60 * 60 * 1000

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

// Every device that sees someone leave does this at once: the log decides which key counts, and the others follow it.
async function closeBehindLeavers(access: DbAccess, remote: SharingRemote, space: SpaceRow): Promise<string | null> {
  if (!(await access((db) => mustChangeKey(db, space)))) return null
  const attempt = `key_changed_at:${space.id}`
  if (!(await isDue(access, attempt, KEY_CHANGE_INTERVAL_MS, nowOf(remote)))) return null
  try {
    return (await renewKey(access, remote, space.id)).id
  } catch (error) {
    // Only a refusal is worth waiting an hour: without a connection, the next sync tries again.
    const isOffline = error instanceof SyncError && error.kind === "network"
    if (isOffline) await access((db) => db.delete(syncState).where(eq(syncState.key, attempt)))
    throw error
  }
}

/**
 * The part that needs the network: finds the new key of a space whose log was deleted or cut short, changes that of a
 * space someone left, and deletes the invitations that expired. Failures are tried again later. Returns the ids of the spaces that have rows to send.
 */
export async function maintainSpaces(access: DbAccess, remote: SharingRemote): Promise<string[]> {
  const toSync = new Set<string>()
  for (const space of await access(listSpaces)) {
    try {
      if (await lookForNewKey(access, remote, space)) toSync.add(space.id)
      if (await isDue(access, `invites_checked_at:${space.id}`, INVITE_INTERVAL_MS, nowOf(remote))) {
        await deleteExpiredInvites(remote, space)
      }
      const renewedId = await closeBehindLeavers(access, remote, space)
      if (renewedId !== null) toSync.add(renewedId)
    } catch {}
  }
  await closeInvites(access, remote).catch(() => undefined)
  for (const id of await access((db) => settleSpaces(db, remote.masterKey))) toSync.add(id)
  return [...toSync]
}
