import { type Db, members, type SpaceRow, spaces, tasks } from "@tickleaf/db"
import { and, eq, inArray } from "@tickleaf/db/orm"
import { nowIso, touched } from "@/lib/services/clock"
import { applyAnswers, endSpace } from "./left-spaces"
import { type MemberKeys, ownMemberKeys } from "./member-keys"
import { followRotation } from "./rotation"
import { isCut, rotationOf } from "./rotation-notice"
import { hasRows, relabelSpace, successorOf } from "./space-rows"
import { listMembers } from "./spaces"

type OwnKeys = ReadonlyMap<string, MemberKeys>

// One of my devices already followed a change of key, or left: the personal log said so before the space did.
async function settleRetiredSpace(db: Db, space: SpaceRow): Promise<string | null> {
  if (!(await hasRows(db, space.id))) return null
  const successor = await successorOf(db, space)
  if (!successor) {
    await endSpace(db, space)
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
  await applyAnswers(db, masterKey)
  return [...toSync]
}
