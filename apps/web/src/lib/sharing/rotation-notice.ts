import { type Db, members, syncState } from "@tickleaf/db"
import { and, eq, isNull } from "@tickleaf/db/orm"
import { z } from "zod"
import { memberIdOf } from "./member-keys"

const rotationSchema = z.object({
  spaceId: z.string().regex(/^[0-9a-f]{32}$/),
  from: z.string().min(1),
  seals: z.record(z.string(), z.string()),
})

const noticeSchema = z.object({ rotation: rotationSchema })

/**
 * Last entry that counts in the log of a space: the space goes on under a new id, and `seals` gives each remaining
 * member what they need to derive the new key. `from` is the public key of the member who changed it.
 */
export type Rotation = z.infer<typeof rotationSchema>

export function readRotation(plain: unknown): Rotation | null {
  const notice = noticeSchema.safeParse(plain)
  return notice.success ? notice.data.rotation : null
}

function rotationKey(spaceId: string): string {
  return `rotation:${spaceId}`
}

function goneKey(spaceId: string): string {
  return `gone:${spaceId}`
}

function cutKey(spaceId: string): string {
  return `cut:${spaceId}`
}

async function readState(db: Db, key: string): Promise<string | null> {
  const [row] = await db.select().from(syncState).where(eq(syncState.key, key))
  return row?.value ?? null
}

export async function recordRotation(db: Db, spaceId: string, rotation: Rotation): Promise<void> {
  const row = { key: rotationKey(spaceId), value: JSON.stringify(rotation) }
  await db.insert(syncState).values(row).onConflictDoNothing()
}

export async function rotationOf(db: Db, spaceId: string): Promise<Rotation | null> {
  const value = await readState(db, rotationKey(spaceId))
  if (value === null) return null
  try {
    return rotationSchema.parse(JSON.parse(value))
  } catch {
    return null
  }
}

export async function forgetRotation(db: Db, spaceId: string): Promise<void> {
  await db.delete(syncState).where(eq(syncState.key, rotationKey(spaceId)))
}

/**
 * The key of the space alone is enough to announce a change: only that of a member who is still there counts. Without
 * any member to compare it with, it is taken as it is.
 */
export async function isRotationByMember(db: Db, spaceId: string, { from }: Rotation): Promise<boolean> {
  const authorId = await memberIdOf(from)
  const listed = await db
    .select({ id: members.id })
    .from(members)
    .where(and(eq(members.spaceId, spaceId), isNull(members.deletedAt)))
  return listed.length === 0 || listed.some(({ id }) => id === authorId)
}

/** Announcements that lead to different spaces: at most one of them can be trusted. */
export function contradict(rotations: readonly Rotation[]): boolean {
  return rotations.some(({ spaceId }) => spaceId !== rotations[0]?.spaceId)
}

async function setFlag(db: Db, key: string): Promise<void> {
  await db.insert(syncState).values({ key, value: "1" }).onConflictDoNothing()
}

/** The relay no longer has this log. Only a new key, found by maintainSpaces, brings the space back. */
export function recordGone(db: Db, spaceId: string): Promise<void> {
  return setFlag(db, goneKey(spaceId))
}

export async function isGone(db: Db, spaceId: string): Promise<boolean> {
  return (await readState(db, goneKey(spaceId))) !== null
}

/**
 * Entries are missing between the cursor and the first one received. It is usually a compaction, but someone who was
 * removed can delete the change of key that way, and leave another one in its place: nothing must be sent, nor any
 * new key followed, until maintainSpaces has checked.
 */
export function recordCut(db: Db, spaceId: string): Promise<void> {
  return setFlag(db, cutKey(spaceId))
}

export async function isCut(db: Db, spaceId: string): Promise<boolean> {
  return (await readState(db, cutKey(spaceId))) !== null
}

export async function clearCut(db: Db, spaceId: string): Promise<void> {
  await db.delete(syncState).where(eq(syncState.key, cutKey(spaceId)))
}
