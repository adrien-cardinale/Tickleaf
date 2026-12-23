import { clockOf, NEVER } from "@tickleaf/core"
import {
  attachments,
  type Db,
  fileGrants,
  type LeftSpaceContent,
  leftSpaces,
  PERSONAL_FIELDS,
  projects,
  type SpaceRow,
  sections,
  spaces,
  type TaskRow,
  taskOverlays,
  tasks,
} from "@tickleaf/db"
import { and, asc, eq, inArray, isNotNull, isNull, notInArray, or } from "@tickleaf/db/orm"
import { deriveBytes, toHex } from "@/lib/crypto/envelope"
import { newId, nowIso, touched } from "@/lib/services/clock"
import { justAfter } from "@/lib/sync/sync-reminders"
import { keepCopies } from "./kept-copies"
import { dropRows, purgeSpace, retireSpace } from "./space-rows"

// When a change of key leaves me out, the space stops for me at once. What this device held of it is set aside, out of
// the lists and of the exchanges, until I say on one of my devices whether to keep it.

const IDS_PER_STATEMENT = 500

/** `isErasedElsewhere`: another of my devices erased it, without the changes that only this one has. */
export type LeftSpace = { id: string; name: string; isErasedElsewhere: boolean }

export async function listLeftSpaces(db: Db): Promise<LeftSpace[]> {
  const rows = await db
    .select({ id: leftSpaces.id, name: leftSpaces.name, leftOut: spaces.leftOut })
    .from(leftSpaces)
    .leftJoin(spaces, eq(spaces.id, leftSpaces.id))
    .orderBy(asc(leftSpaces.createdAt))
  return rows.map(({ id, name, leftOut }) => ({ id, name, isErasedElsewhere: leftOut === "erased" }))
}

/** The contents that must stay on the device, although no row names them. */
export async function filesSetAside(db: Db): Promise<string[]> {
  const rows = await db.select({ content: leftSpaces.content }).from(leftSpaces)
  return rows.flatMap(({ content }) => content.attachments.filter(isAlive).map(({ sha256 }) => sha256))
}

function isAlive({ deletedAt }: { deletedAt: string | null }): boolean {
  return deletedAt === null
}

// On a shared task, the personal fields mirror my overlay, which has their clocks. One that another device deleted, when
// it answered, still says what I had chosen.
async function withOverlays(db: Db, rows: readonly TaskRow[]): Promise<TaskRow[]> {
  const overlays = new Map((await db.select().from(taskOverlays)).map((row) => [row.id, row]))
  return rows.map((row) => {
    const overlay = overlays.get(row.id)
    const { reminderAt, focusDate, place } = overlay ?? row
    const clocks = PERSONAL_FIELDS.map((field) => [field, overlay ? clockOf(overlay, field) : NEVER])
    return { ...row, reminderAt, focusDate, place, clocks: { ...row.clocks, ...Object.fromEntries(clocks) } }
  })
}

// With what was deleted here and that nobody knows yet: a copy kept on another device must lose it too.
async function contentOf(db: Db, spaceId: string): Promise<LeftSpaceContent> {
  const wanted = (table: typeof projects | typeof sections | typeof tasks | typeof attachments) =>
    and(eq(table.spaceId, spaceId), or(isNull(table.deletedAt), isNull(table.syncVersion)))
  return {
    projects: await db.select().from(projects).where(wanted(projects)),
    sections: await db.select().from(sections).where(wanted(sections)),
    tasks: await withOverlays(db, await db.select().from(tasks).where(wanted(tasks))),
    attachments: await db.select().from(attachments).where(wanted(attachments)),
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
  if (!content.projects.some(isAlive) && !content.tasks.some(isAlive)) return purgeSpace(db, space.id)
  const hasUnsent = Object.values(content).some((rows) => rows.some(({ syncVersion }) => syncVersion === null))
  await db
    .insert(leftSpaces)
    .values({ id, name: space.name, content, hasUnsent, createdAt: nowIso() })
    .onConflictDoNothing()
  // My reminders on its tasks stay as they are: another device may be the one that keeps them.
  await dropRows(db, space.id)
  await retireSpace(db, space.id)
}

export async function leaveOut(db: Db, space: SpaceRow): Promise<void> {
  if (space.leftOut === null) {
    // Another device may have answered already: whatever the hour, an answer wins over the question.
    const leftOut = justAfter(clockOf(space, "leftOut"))
    await db
      .update(spaces)
      .set({ leftOut: "unanswered", ...touched(), clocks: { ...space.clocks, leftOut } })
      .where(eq(spaces.id, space.id))
  }
  await setAside(db, space, space.id)
}

/** Another of my devices saw this space end. It knows whether I left, or was left out. */
export async function endSpace(db: Db, space: SpaceRow): Promise<void> {
  const [leftOut] = await db
    .select({ id: spaces.id })
    .from(spaces)
    .where(and(eq(spaces.memberId, space.memberId), isNotNull(spaces.leftOut)))
    .limit(1)
  await (leftOut ? setAside(db, space, leftOut.id) : purgeSpace(db, space.id))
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

type LeftRow = typeof leftSpaces.$inferSelect

async function settleContent(db: Db, { id, content, copySeed }: LeftRow, keep: boolean): Promise<void> {
  if (keep) await keepCopies(db, content, copySeed ?? newId())
  else await db.delete(fileGrants).where(eq(fileGrants.spaceId, id))
  await dropReminders(db, content)
  await db.delete(leftSpaces).where(eq(leftSpaces.id, id))
}

/** Ends the wait on all my devices. Kept, the lists become personal ones, on this device and through my own log. */
export function answerLeftSpace(db: Db, id: string, { keep }: { keep: boolean }): Promise<void> {
  return db.transaction(async (tx) => {
    const [left] = await tx.select().from(leftSpaces).where(eq(leftSpaces.id, id))
    if (!left) return
    await settleContent(tx, left, keep)
    await markLeftOut(tx, id, keep ? "kept" : "erased")
  })
}

/**
 * An answer given on another of my devices counts here too. What only this device has joins the copy that was kept.
 * Nobody agreed to lose it when the lists were erased: the question stays.
 */
export async function applyAnswers(db: Db, masterKey: Uint8Array): Promise<void> {
  const rows = await db
    .select({ left: leftSpaces, leftOut: spaces.leftOut })
    .from(leftSpaces)
    .innerJoin(spaces, eq(spaces.id, leftSpaces.id))
  for (const { left, leftOut } of rows) {
    const copySeed = left.copySeed ?? toHex(await deriveBytes(masterKey, `kept-copy/${left.id}`))
    if (left.copySeed === null) await db.update(leftSpaces).set({ copySeed }).where(eq(leftSpaces.id, left.id))
    const isKept = leftOut === "kept"
    if (!isKept && (leftOut !== "erased" || left.hasUnsent)) continue
    try {
      await db.transaction((tx) => settleContent(tx, { ...left, copySeed }, isKept))
    } catch (error) {
      console.error("Copie d’un espace partagé en échec", left.id, error)
    }
  }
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
