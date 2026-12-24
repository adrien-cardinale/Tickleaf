import {
  attachments,
  type Db,
  projects,
  sections,
  type TaskOverlayRow,
  type TaskRow,
  taskOverlays,
  tasks,
} from "@tickleaf/db"
import { inArray } from "@tickleaf/db/orm"
import { bringAlong, bringSublists } from "./bring-along"
import { carryChanges, type MovedRow, withOverlayClocks } from "./carry-changes"
import { nowIso } from "./clock"
import { HELD_TABLES, releaseCopies } from "./held-moves"
import { type IdPair, type Relocation, selectByIds, setDeletedAt } from "./relocation"

type EditableKind = "projects" | "sections" | "tasks"
const EDITABLE: readonly EditableKind[] = ["projects", "sections", "tasks"]

const originalsOf = (pairs: readonly IdPair[]) => pairs.map(([id]) => id)
const copiesOf = (pairs: readonly IdPair[]) => pairs.map(([, id]) => id)
const backwards = (pairs: readonly IdPair[]) => new Map(pairs.map(([id, copyId]) => [copyId, id]))

async function rowsOf(db: Db, kind: EditableKind, ids: readonly string[]): Promise<Map<string, MovedRow>> {
  const table = HELD_TABLES[kind]
  const rows: MovedRow[] = await selectByIds(ids, (chunk) => db.select().from(table).where(inArray(table.id, chunk)))
  if (kind !== "tasks") return new Map(rows.map((row) => [row.id, row]))
  const overlays: TaskOverlayRow[] = await selectByIds(ids, (chunk) =>
    db.select().from(taskOverlays).where(inArray(taskOverlays.id, chunk)),
  )
  const byTask = new Map(overlays.map((overlay) => [overlay.id, overlay]))
  return new Map(
    rows.map((row) => [
      row.id,
      (row as unknown as TaskRow).spaceId === null ? row : withOverlayClocks(row, byTask.get(row.id)),
    ]),
  )
}

type Copies = Record<EditableKind, Map<string, MovedRow>>

async function readCopies(db: Db, relocation: Relocation): Promise<Copies> {
  return {
    projects: await rowsOf(db, "projects", copiesOf(relocation.projects)),
    sections: await rowsOf(db, "sections", copiesOf(relocation.sections)),
    tasks: await rowsOf(db, "tasks", copiesOf(relocation.tasks)),
  }
}

async function swapBack(db: Db, relocation: Relocation): Promise<void> {
  const timestamp = nowIso()
  const tables = [
    [projects, relocation.projects],
    [sections, relocation.sections],
    [tasks, relocation.tasks],
    [taskOverlays, relocation.tasks],
    [attachments, relocation.attachments],
  ] as const
  for (const [table, pairs] of tables) {
    await setDeletedAt(db, table, copiesOf(pairs), timestamp)
    await setDeletedAt(db, table, originalsOf(pairs), null)
    await releaseCopies(db, copiesOf(pairs))
  }
}

/**
 * Brings the original rows back and tombstones the copies. What anyone did to the copies since comes back too, and so
 * does everything that was added to them, by me or by the others: like when a list stops being shared, nothing may be
 * left behind in a list that is no longer there.
 */
export function undoRelocation(db: Db, relocation: Relocation): Promise<void> {
  return db.transaction(async (tx) => {
    const copies = await readCopies(tx, relocation)
    await swapBack(tx, relocation)
    let logs: { from: string | null; to: string | null } | null = null
    for (const kind of EDITABLE) {
      const originals = await rowsOf(tx, kind, originalsOf(relocation[kind]))
      for (const [id, copyId] of relocation[kind]) {
        const [from, to] = [copies[kind].get(copyId), originals.get(id)]
        if (!from || !to) continue
        logs ??= { from: from.spaceId, to: to.spaceId }
        await carryChanges(tx, kind, { from, to, since: relocation.movedAt })
      }
    }
    if (logs === null) return
    const links = {
      projects: backwards(relocation.projects),
      sections: backwards(relocation.sections),
      tasks: backwards(relocation.tasks),
    }
    await bringSublists(tx, links, logs)
    await bringAlong(tx, links, logs)
  })
}
