import {
  attachments,
  type Db,
  fileGrants,
  type LeftSpaceContent,
  leftSpaces,
  projects,
  type SpaceRow,
  sections,
  spaces,
  taskOverlays,
  tasks,
} from "@tickleaf/db"
import { and, asc, eq, inArray, isNull, notInArray } from "@tickleaf/db/orm"
import { nowIso, touched } from "@/lib/services/clock"
import { insertPersonalCopies } from "@/lib/services/relocation"
import { dropRows, purgeSpace, retireSpace } from "./space-rows"

// When a change of key leaves me out, the space stops for me at once. What this device held of it is set aside, out of
// the lists and of the exchanges, until I say on one of my devices whether to keep it.

const IDS_PER_STATEMENT = 500

export type LeftSpace = { id: string; name: string }

export function listLeftSpaces(db: Db): Promise<LeftSpace[]> {
  return db.select({ id: leftSpaces.id, name: leftSpaces.name }).from(leftSpaces).orderBy(asc(leftSpaces.createdAt))
}

/** The contents that must stay on the device, although no row names them. */
export async function filesSetAside(db: Db): Promise<string[]> {
  const rows = await db.select({ content: leftSpaces.content }).from(leftSpaces)
  return rows.flatMap(({ content }) => content.attachments.map(({ sha256 }) => sha256))
}

async function contentOf(db: Db, spaceId: string): Promise<LeftSpaceContent> {
  const alive = (table: typeof projects | typeof sections | typeof tasks | typeof attachments) =>
    and(eq(table.spaceId, spaceId), isNull(table.deletedAt))
  return {
    projects: await db.select().from(projects).where(alive(projects)),
    sections: await db.select().from(sections).where(alive(sections)),
    tasks: await db.select().from(tasks).where(alive(tasks)),
    attachments: await db.select().from(attachments).where(alive(attachments)),
  }
}

async function markLeftOut(db: Db, id: string, leftOut: SpaceRow["leftOut"]): Promise<void> {
  await db
    .update(spaces)
    .set({ leftOut, ...touched() })
    .where(eq(spaces.id, id))
}

/** `id`: the space that left me out, when this device had not followed its last keys. */
async function setAside(db: Db, space: SpaceRow, id: string): Promise<void> {
  const content = await contentOf(db, space.id)
  if (content.projects.length === 0 && content.tasks.length === 0) return purgeSpace(db, space.id)
  await db.insert(leftSpaces).values({ id, name: space.name, content, createdAt: nowIso() }).onConflictDoNothing()
  // My reminders on its tasks stay as they are: another device may be the one that keeps them.
  await dropRows(db, space.id)
  await retireSpace(db, space.id)
}

export async function leaveOut(db: Db, space: SpaceRow): Promise<void> {
  await markLeftOut(db, space.id, "unanswered")
  await setAside(db, space, space.id)
}

/** Another of my devices saw this space end. It knows whether I left, or was left out and did not answer yet. */
export async function endSpace(db: Db, space: SpaceRow): Promise<void> {
  const [unanswered] = await db
    .select({ id: spaces.id })
    .from(spaces)
    .where(and(eq(spaces.memberId, space.memberId), eq(spaces.leftOut, "unanswered")))
    .limit(1)
  await (unanswered ? setAside(db, space, unanswered.id) : purgeSpace(db, space.id))
}

/** An answer given on another of my devices counts here too. */
export async function forgetAnswered(db: Db): Promise<void> {
  const answered = db.select({ id: spaces.id }).from(spaces).where(eq(spaces.leftOut, "answered"))
  await db.delete(leftSpaces).where(inArray(leftSpaces.id, answered))
}

// Invited again meanwhile, I have the same tasks once more, and my reminders on them.
async function dropReminders(db: Db, content: LeftSpaceContent): Promise<void> {
  const present = db.select({ id: tasks.id }).from(tasks)
  for (let start = 0; start < content.tasks.length; start += IDS_PER_STATEMENT) {
    const ids = content.tasks.slice(start, start + IDS_PER_STATEMENT).map(({ id }) => id)
    await db
      .update(taskOverlays)
      .set({ deletedAt: nowIso(), ...touched() })
      .where(and(inArray(taskOverlays.id, ids), notInArray(taskOverlays.id, present), isNull(taskOverlays.deletedAt)))
  }
}

/** Ends the wait on all my devices. Kept, the lists become personal ones, on this device and through my own log. */
export function answerLeftSpace(db: Db, id: string, { keep }: { keep: boolean }): Promise<void> {
  return db.transaction(async (tx) => {
    const [left] = await tx.select().from(leftSpaces).where(eq(leftSpaces.id, id))
    if (!left) return
    if (keep) await insertPersonalCopies(tx, left.content)
    else await tx.delete(fileGrants).where(eq(fileGrants.spaceId, id))
    await dropReminders(tx, left.content)
    await tx.delete(leftSpaces).where(eq(leftSpaces.id, id))
    await markLeftOut(tx, id, "answered")
  })
}

/** I was leaving this space when it left me out: there is nothing more to ask. */
export async function dropLeftSpace(db: Db, memberId: string): Promise<void> {
  const rows = await db
    .select({ id: leftSpaces.id })
    .from(leftSpaces)
    .innerJoin(spaces, eq(spaces.id, leftSpaces.id))
    .where(eq(spaces.memberId, memberId))
  for (const { id } of rows) await answerLeftSpace(db, id, { keep: false })
}
