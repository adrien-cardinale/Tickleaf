import { type Db, type HeldMoveRow, heldMoves } from "@tickleaf/db"
import { and, eq, inArray, isNotNull, isNull } from "@tickleaf/db/orm"
import { bringAlong } from "../services/bring-along"
import { carryChanges, type MovedRow } from "../services/carry-changes"
import { HELD_TABLES, type HeldKind, hasHeldMoves, heldAmong } from "../services/held-moves"
import type { SyncPayload } from "./sync-schemas"

// While a move is held, my other devices still show the original and can work on it. What they do there goes on to the
// copy, or the end of the wait would take it away. Their deletions do not: each may have moved the same list.

type Target = Pick<HeldMoveRow, "id" | "copyId"> & { spaceId: string | null }

/** The copies that are still in their group. */
async function heldTargets(db: Db, kind: HeldKind): Promise<Target[]> {
  const table = HELD_TABLES[kind]
  return db
    .select({ id: heldMoves.id, copyId: heldMoves.copyId, spaceId: table.spaceId })
    .from(heldMoves)
    .innerJoin(table, eq(table.id, heldMoves.copyId))
    .where(and(eq(heldMoves.kind, kind), isNotNull(table.spaceId), isNull(table.deletedAt)))
}

async function rowById(db: Db, kind: HeldKind, id: string): Promise<MovedRow | undefined> {
  const table = HELD_TABLES[kind]
  const [row] = await db.select().from(table).where(eq(table.id, id))
  return row
}

async function passOnChanges(db: Db, kind: HeldKind, received: readonly { id: string }[]): Promise<void> {
  const targets = new Set((await heldTargets(db, kind)).map(({ id }) => id))
  const ids = [...new Set(received.map(({ id }) => id))].filter((id) => targets.has(id))
  if (ids.length === 0) return
  const table = HELD_TABLES[kind]
  const originals: MovedRow[] = await db.select().from(table).where(inArray(table.id, ids))
  const held = await heldAmong(db, originals)
  for (const from of originals) {
    const move = held.get(from.id)
    const to = move && (await rowById(db, kind, move.copyId))
    if (to) await carryChanges(db, kind, { from, to })
  }
}

async function takeAdditions(db: Db): Promise<void> {
  const targets = {
    projects: await heldTargets(db, "projects"),
    sections: await heldTargets(db, "sections"),
    tasks: await heldTargets(db, "tasks"),
  }
  const spaceIds = new Set([...targets.projects, ...targets.tasks].map(({ spaceId }) => spaceId))
  for (const to of spaceIds) {
    const linksOf = (rows: Target[]) =>
      new Map(rows.filter(({ spaceId }) => spaceId === to).map(({ id, copyId }) => [id, copyId]))
    const links = {
      projects: linksOf(targets.projects),
      sections: linksOf(targets.sections),
      tasks: linksOf(targets.tasks),
    }
    await bringAlong(db, links, { from: null, to })
  }
}

/** Passes on to the copies what my other devices just did to the originals. */
export async function followHeldOriginals(db: Db, payloads: readonly SyncPayload[]): Promise<void> {
  if (payloads.length === 0 || !(await hasHeldMoves(db))) return
  for (const kind of Object.keys(HELD_TABLES) as HeldKind[]) {
    const received = payloads.flatMap((payload): { id: string }[] => payload[kind])
    await passOnChanges(db, kind, received)
  }
  await takeAdditions(db)
}
