import { type Db, members, type SpaceRow, spaces } from "@tickleaf/db"
import { and, eq, isNull, notInArray } from "@tickleaf/db/orm"
import { deriveBytes, fromBase64, toBase64 } from "@/lib/crypto/envelope"
import { generateMasterKey } from "@/lib/crypto/master-key"
import { nowIso, touched } from "@/lib/services/clock"
import { noteLeaversWithKey } from "./departures"
import { endSpace, leaveOut } from "./left-spaces"
import { farewellOf, isGenuineMember, type MemberKeys, memberIdOf, pairVault } from "./member-keys"
import type { Rotation } from "./rotation-notice"
import { purgeSpace, relabelSpace } from "./space-rows"
import { listMembers, spaceIdOf } from "./spaces"

type SealTarget = { id: string; publicKey: string }

export type RotationPlan = { key: Uint8Array; rotation: Rotation }

function sealPurpose(spaceId: string): string {
  return `space-rotation/${spaceId}`
}

// The members receive a seed, not the key. The new key depends on the id of the old space, so nobody can announce
// the key of another space they share with someone and have the two merged on that person's devices.
function keyFromSeed(seed: Uint8Array, oldSpaceId: string): Promise<Uint8Array> {
  return deriveBytes(seed, `space-key/${oldSpaceId}`)
}

async function sealSeed(seed: Uint8Array, target: SealTarget, me: MemberKeys, spaceId: string): Promise<string | null> {
  if (!(await isGenuineMember(target))) return null
  try {
    return await (await pairVault(me.privateKey, target.publicKey, sealPurpose(spaceId))).encryptText(toBase64(seed))
  } catch {
    return null
  }
}

/** A new key for the members who stay. One whose public key is broken is left out and needs a new invitation. */
export async function planRotation(
  spaceId: string,
  remaining: readonly SealTarget[],
  me: MemberKeys,
): Promise<RotationPlan> {
  const seed = generateMasterKey()
  const key = await keyFromSeed(seed, spaceId)
  const seals: Record<string, string> = {}
  for (const member of remaining) {
    const seal = await sealSeed(seed, member, me, spaceId)
    if (seal !== null) seals[member.id] = seal
  }
  return { key, rotation: { spaceId: await spaceIdOf(key), from: me.publicKey, seals } }
}

async function openSeal(spaceId: string, rotation: Rotation, me: MemberKeys): Promise<Uint8Array | null> {
  const seal = rotation.seals[me.id]
  if (seal === undefined) return null
  try {
    const vault = await pairVault(me.privateKey, rotation.from, sealPurpose(spaceId))
    const key = await keyFromSeed(fromBase64(await vault.decryptText(seal)), spaceId)
    return (await spaceIdOf(key)) === rotation.spaceId ? key : null
  } catch {
    return null
  }
}

// The new key was not sealed to them: they are out, and must not be offered it by the next change of key.
// Whoever made it knows it all the same: they stay on the list, where they can still be removed. When nobody on the
// list made it, there is no telling who knows it, and nobody is said to be out.
async function dropMembersWithoutSeal(db: Db, spaceId: string, { from, seals }: Rotation): Promise<void> {
  const authorId = await memberIdOf(from)
  if (!(await listMembers(db, spaceId)).some(({ id }) => id === authorId)) return
  const kept = [authorId, ...Object.keys(seals)]
  await db
    .update(members)
    .set({ deletedAt: nowIso(), ...touched() })
    .where(and(eq(members.spaceId, spaceId), isNull(members.deletedAt), notInArray(members.id, kept)))
}

/** Gives the space its new key and id. Returns null when another of my devices already saw the new space end. */
export async function adoptKey(db: Db, space: SpaceRow, { key, rotation }: RotationPlan): Promise<string | null> {
  const id = rotation.spaceId
  const timestamp = nowIso()
  const { name, serverUrl, memberId } = space
  const stamps = { createdAt: timestamp, updatedAt: timestamp }
  await db
    .insert(spaces)
    .values({ id, name, key: toBase64(key), serverUrl, memberId, ...stamps })
    .onConflictDoNothing()
  const [successor] = await db.select().from(spaces).where(eq(spaces.id, id))
  if (successor?.deletedAt) {
    await endSpace(db, space)
    return null
  }
  await relabelSpace(db, space.id, id)
  await dropMembersWithoutSeal(db, id, rotation)
  await noteLeaversWithKey(db, id, rotation)
  return id
}

async function saidFarewell(
  db: Db,
  { memberId }: SpaceRow,
  ownKeys: ReadonlyMap<string, MemberKeys>,
): Promise<boolean> {
  const keys = ownKeys.get(memberId)
  const [me] = await db.select().from(members).where(eq(members.id, memberId))
  return keys !== undefined && me?.deletedAt != null && me.farewell === (await farewellOf(keys))
}

/** Follows a change of key announced by another member, or sets the space aside when it leaves me out. */
export async function followRotation(
  db: Db,
  space: SpaceRow,
  rotation: Rotation,
  ownKeys: ReadonlyMap<string, MemberKeys>,
): Promise<string | null> {
  const mine = [...ownKeys.values()].filter((keys) => keys.id === space.memberId || rotation.seals[keys.id])
  // Without the key of my own member row, being left out can't be told from not knowing yet: wait for my other devices.
  if (mine.length === 0) return null
  for (const keys of mine) {
    const key = await openSeal(space.id, rotation, keys)
    if (key) return adoptKey(db, space, { key, rotation })
  }
  // I left, from a device that could not tell the others through my own log.
  if (await saidFarewell(db, space, ownKeys)) await purgeSpace(db, space.id)
  else await leaveOut(db, space)
  return null
}
