import { clockOf, DEFAULT_CLOCK, NEVER } from "@tickleaf/core"
import { type Db, projects } from "@tickleaf/db"
import { eq, isNotNull } from "@tickleaf/db/orm"
import { observeUpdate } from "@/lib/services/clock"
import { bringRow } from "@/lib/sync/sync-apply"
import { isSameValue, type MergeableRow } from "@/lib/sync/sync-merge"
import { justAfter, latestOf } from "@/lib/sync/sync-reminders"
import { fieldsOf, latestUpdatedAt, PERSONAL_LOG, type SyncTableEntry, tablesOf } from "@/lib/sync/sync-tables"

/**
 * What an older version left: its database now, and as it was when it was last taken from. Both already migrated.
 * `unreadable`: something was taken, but nothing says any more what it was.
 */
export type OlderDatabase = { now: Db; taken: Db | null | "unreadable" }

async function rowsById(db: Db, { table }: SyncTableEntry): Promise<Map<string, MergeableRow>> {
  const rows = (await db.select().from(table)) as unknown as MergeableRow[]
  return new Map(rows.map((row) => [row.id, row]))
}

/** The row speaks only of these fields: the others hold what the older version had not learnt. */
function speakingOf(row: MergeableRow, fields: readonly string[]): MergeableRow | null {
  if (fields.length === 0) return null
  const clocks = Object.fromEntries(fields.map((field) => [field, clockOf(row, field)]))
  return { ...row, clocks: { [DEFAULT_CLOCK]: NEVER, ...clocks } }
}

function changedSince(base: MergeableRow, row: MergeableRow, fields: readonly string[]): MergeableRow | null {
  const changed = fields.filter((field) => !isSameValue(row[field], base[field]))
  return speakingOf(row, changed)
}

/**
 * Without knowing what was taken, a value that differs may be a change or only an old one, and the older version dates
 * the row as a whole. Only the fields that never changed on their own since are open to it. No row of mine is ever
 * erased here, only marked: one that is missing is new.
 */
function unsettledHere(row: MergeableRow, local: MergeableRow | undefined, fields: readonly string[]) {
  if (!local) return row
  const open = fields.filter((field) => local.clocks[field] === undefined && !isSameValue(row[field], local[field]))
  return speakingOf(row, open)
}

async function findRow(db: Db, { table }: SyncTableEntry, id: string): Promise<MergeableRow | undefined> {
  const [row] = await db.select().from(table).where(eq(table.id, id))
  return row as unknown as MergeableRow | undefined
}

/** Someone worked on this task without knowing that it was deleted here, or moved to a shared list: it comes back. */
function broughtBack(row: MergeableRow, local: MergeableRow): MergeableRow {
  const clock = justAfter(latestOf(row.updatedAt, clockOf(local, "deletedAt")))
  return { ...row, clocks: { ...row.clocks, deletedAt: clock } }
}

/** Returns whether the change met something deleted here since. */
async function takeRow(db: Db, entry: SyncTableEntry, row: MergeableRow, isKnown: boolean): Promise<boolean> {
  const local = await findRow(db, entry, row.id)
  const isGone = isKnown && local !== undefined && local.deletedAt !== null
  const comesBack = isGone && entry.name === "tasks" && row.deletedAt === null
  await bringRow(db, entry.name, comesBack ? broughtBack(row, local) : row)
  return isGone
}

/**
 * Takes the changes made with an older version since the last time, field by field. Returns whether some of them were
 * made to tasks or lists deleted or shared here meanwhile, which the person has to know.
 */
export async function takeOlderChanges(db: Db, { now, taken }: OlderDatabase): Promise<boolean> {
  const goneLists = new Set(
    (await db.select({ id: projects.id }).from(projects).where(isNotNull(projects.deletedAt))).map(({ id }) => id),
  )
  // What is written here has to come after all that either version has seen.
  for (const latest of [await latestUpdatedAt(db), await latestUpdatedAt(now)]) if (latest) observeUpdate(latest)
  let metDeleted = false
  for (const entry of tablesOf(PERSONAL_LOG)) {
    const fields = fieldsOf(entry, PERSONAL_LOG)
    const isLost = taken === "unreadable"
    const known = taken ? await rowsById(isLost ? db : taken, entry) : new Map<string, MergeableRow>()
    for (const row of (await rowsById(now, entry)).values()) {
      const base = known.get(row.id)
      const change = isLost ? unsettledHere(row, base, fields) : base ? changedSince(base, row, fields) : row
      if (!change) continue
      const isAddedToGoneList = !base && row.deletedAt === null && goneLists.has(String(row.projectId))
      if ((await takeRow(db, entry, change, base !== undefined && !isLost)) || isAddedToGoneList) metDeleted = true
    }
  }
  return metDeleted
}
