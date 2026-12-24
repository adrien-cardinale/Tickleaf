import { attachments, type Db, type HeldMoveRow, heldMoves, projects, sections, tasks } from "@tickleaf/db"
import { and, eq, inArray, type SQL, sql } from "@tickleaf/db/orm"

// Moving something of mine into a shared list deletes it from my own log and adds it to the log of the group. My other
// devices read both: if the deletion came first, they would lose the list for as long as the group can't be reached or
// its relay is full. The deletion is therefore held back until the group has accepted everything that moved with it.

export const HELD_TABLES = { projects, sections, tasks, attachments } as const

export type HeldKind = HeldMoveRow["kind"]
type HeldTable = (typeof HELD_TABLES)[HeldKind]
type IdPair = readonly [from: string, to: string]
type ClockedRow = { id: string; clocks: Record<string, string> }

const IDS_PER_STATEMENT = 500
const KINDS = Object.keys(HELD_TABLES) as HeldKind[]

export function isHeldKind(name: string): name is HeldKind {
  return name in HELD_TABLES
}

export async function hasHeldMoves(db: Db): Promise<boolean> {
  return (await db.select({ id: heldMoves.id }).from(heldMoves).limit(1)).length > 0
}

async function deletionClocks(db: Db, kind: HeldKind, ids: string[]): Promise<Map<string, string | undefined>> {
  const table = HELD_TABLES[kind]
  const rows = await db.select({ id: table.id, clocks: table.clocks }).from(table).where(inArray(table.id, ids))
  return new Map(rows.map(({ id, clocks }) => [id, clocks.deletedAt]))
}

/** Runs the deletion of these originals, a few hundred at most, and holds it back from my own log. */
export async function holdDeletion(
  db: Db,
  { kind, moveId, pairs }: { kind: HeldKind; moveId: string; pairs: readonly IdPair[] },
  deleteOriginals: () => Promise<void>,
): Promise<void> {
  if (pairs.length === 0) return
  const ids = pairs.map(([id]) => id)
  const before = await deletionClocks(db, kind, ids)
  await deleteOriginals()
  const after = await deletionClocks(db, kind, ids)
  const rows = pairs.map(([id, copyId]) => ({
    ...{ id, kind, copyId, moveId },
    previousClock: before.get(id) ?? null,
    deletionClock: after.get(id) ?? "",
  }))
  await db.delete(heldMoves).where(inArray(heldMoves.id, ids))
  await db.insert(heldMoves).values(rows)
}

/** The copies moved on to another group before the first one took them: the wait is for where they are now. */
export async function followCopies(db: Db, pairs: readonly IdPair[]): Promise<void> {
  if (!(await hasHeldMoves(db))) return
  for (const [from, to] of pairs) {
    const isAwaited = and(eq(heldMoves.copyId, from), eq(heldMoves.isAccepted, false))
    await db.update(heldMoves).set({ copyId: to }).where(isAwaited)
  }
}

/** The copies came back among my own lists, or the move was undone: my own log says it all, at once. */
export async function releaseCopies(db: Db, copyIds: readonly string[]): Promise<void> {
  if (!(await hasHeldMoves(db))) return
  for (let start = 0; start < copyIds.length; start += IDS_PER_STATEMENT) {
    const ids = copyIds.slice(start, start + IDS_PER_STATEMENT)
    await db.delete(heldMoves).where(inArray(heldMoves.copyId, ids))
  }
}

/** A copy that no entry can hold never travels, any more than its original did: nothing waits for it. */
export async function stopAwaiting(db: Db, copyIds: readonly string[]): Promise<void> {
  for (const copyId of copyIds) {
    await db.update(heldMoves).set({ isAccepted: true }).where(eq(heldMoves.copyId, copyId))
  }
}

function copyExists(condition: SQL): SQL {
  const found = KINDS.map(
    (kind) =>
      sql`exists (select 1 from ${HELD_TABLES[kind]} as copy where copy.id = held_moves.copy_id and ${condition})`,
  )
  return sql`(${sql.join(found, sql` or `)})`
}

/**
 * Notes the copies that their log accepted, then lets go of the moves that wait for nothing any more. A copy that was
 * deleted, moved back or taken away with its group is not awaited: it will never be sent.
 */
export async function releaseHeldMoves(db: Db): Promise<void> {
  if (!(await hasHeldMoves(db))) return
  await db
    .update(heldMoves)
    .set({ isAccepted: true })
    .where(and(eq(heldMoves.isAccepted, false), copyExists(sql`copy.sync_version is not null`)))
  const awaited = db
    .select({ moveId: heldMoves.moveId })
    .from(heldMoves)
    .where(and(eq(heldMoves.isAccepted, false), copyExists(sql`copy.deleted_at is null`)))
  await db.delete(heldMoves).where(sql`${heldMoves.moveId} not in ${awaited}`)
}

/** Whether the last word on this row of my own log may be said. A later deletion or a return is not held. */
export function isNotHeld(table: HeldTable): SQL {
  return sql`not exists (select 1 from held_moves where held_moves.id = ${table.id}
    and held_moves.deletion_clock = json_extract(${table.clocks}, '$.deletedAt'))`
}

export async function heldAmong(db: Db, rows: readonly ClockedRow[]): Promise<Map<string, HeldMoveRow>> {
  if (rows.length === 0) return new Map()
  const clocks = new Map(rows.map((row) => [row.id, row.clocks.deletedAt]))
  const found = await db
    .select()
    .from(heldMoves)
    .where(inArray(heldMoves.id, [...clocks.keys()]))
  return new Map(
    found.filter(({ id, deletionClock }) => clocks.get(id) === deletionClock).map((move) => [move.id, move]),
  )
}

/** The rows as my other devices know them: a held deletion is left out, and stays to be sent. */
export async function withoutHeldDeletions<Row extends ClockedRow & { syncVersion: number | null }>(
  db: Db,
  rows: readonly Row[],
): Promise<Row[]> {
  const held = await heldAmong(db, rows)
  return rows.map((row) => {
    const move = held.get(row.id)
    if (!move) return row
    const { deletedAt: _, ...clocks } = row.clocks
    const previous = move.previousClock === null ? {} : { deletedAt: move.previousClock }
    return { ...row, deletedAt: null, clocks: { ...clocks, ...previous }, syncVersion: 0 }
  })
}
