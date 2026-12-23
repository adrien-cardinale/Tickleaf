import { type Db, members, type SpaceRow } from "@tickleaf/db"
import { and, eq, inArray, isNotNull, ne } from "@tickleaf/db/orm"
import { touched } from "@/lib/services/clock"
import { isCut, isGone, type Rotation, rotationOf } from "./rotation-notice"
import { getSpace } from "./spaces"

const hasLeft = and(isNotNull(members.deletedAt), isNotNull(members.leftFrom))

/** Someone left on their own and still knows the key of the space. */
export async function mustChangeKey(db: Db, { id, memberId }: Pick<SpaceRow, "id" | "memberId">): Promise<boolean> {
  if ((await rotationOf(db, id)) || (await isCut(db, id)) || (await isGone(db, id))) return false
  const [leaver] = await db
    .select({ id: members.id })
    .from(members)
    .where(and(eq(members.spaceId, id), hasLeft, eq(members.leftFrom, id), ne(members.id, memberId)))
    .limit(1)
  return leaver !== undefined
}

/** A change of key can cross a departure, and still be sealed to whoever left: another one is needed after it. */
export async function noteLeaversWithKey(db: Db, spaceId: string, { seals }: Rotation): Promise<void> {
  await db
    .update(members)
    .set({ leftFrom: spaceId, ...touched() })
    .where(and(eq(members.spaceId, spaceId), hasLeft, inArray(members.id, Object.keys(seals))))
}

/** Whether maintainSpaces has something to do in the space that can't wait. */
export async function needsUpkeep(db: Db, spaceId: string): Promise<boolean> {
  if (await isCut(db, spaceId)) return true
  const space = await getSpace(db, spaceId)
  return space !== null && mustChangeKey(db, space)
}
