import { type Db, fileOrigins, type LeftSpaceContent } from "@tickleaf/db"
import { toHex } from "@/lib/crypto/envelope"
import { sha256 } from "@/lib/crypto/primitives"
import { bringRow } from "@/lib/sync/sync-apply"

// Several of my devices can keep the same list before they meet, each with changes that the others never saw. All of
// them give a copy the same id and leave the clocks of its fields as they were: the copies then merge like any row.

const encoder = new TextEncoder()

type CopyId = (id: string) => Promise<string>

// The version of the id stays: it tells the files that an import brought. The seed is mine: the members, who know the
// original ids, can't tell which ones my copies have.
function copyIdsFrom(seed: string): CopyId {
  return async (id) => {
    const hex = toHex(await sha256(encoder.encode(`${seed}/${id}`)))
    const variant = ((Number.parseInt(hex.charAt(16), 16) & 0x3) | 0x8).toString(16)
    const last = `${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${id.charAt(14)}${hex.slice(13, 16)}-${last}`
  }
}

/** Personal copies of what was set aside, archived lists, finished tasks and unsent deletions included. */
export async function keepCopies(db: Db, content: LeftSpaceContent, seed: string): Promise<void> {
  const copyIdOf = copyIdsFrom(seed)
  const known = new Set([content.projects, content.sections, content.tasks].flatMap((rows) => rows.map(({ id }) => id)))
  const linkTo = async (id: string | null) => (id !== null && known.has(id) ? copyIdOf(id) : null)
  for (const row of content.projects) {
    await bringRow(db, "projects", { ...row, id: await copyIdOf(row.id), parentId: await linkTo(row.parentId) })
  }
  for (const row of content.sections) {
    const projectId = await linkTo(row.projectId)
    if (projectId !== null) await bringRow(db, "sections", { ...row, id: await copyIdOf(row.id), projectId })
  }
  for (const row of content.tasks) {
    await bringRow(db, "tasks", {
      ...row,
      id: await copyIdOf(row.id),
      projectId: await linkTo(row.projectId),
      sectionId: await linkTo(row.sectionId),
      parentId: await linkTo(row.parentId),
      // A member id means nothing outside of its space.
      assigneeId: null,
      createdBy: null,
      completedBy: null,
    })
  }
  for (const row of content.attachments) {
    const taskId = await linkTo(row.taskId)
    if (taskId === null) continue
    const id = await copyIdOf(row.id)
    await bringRow(db, "attachments", { ...row, id, taskId, movedTo: null })
    // A content that is not on this device yet can still come from the relay of the space.
    const origin = { id, sha256: row.sha256, fromId: row.id, fromSpaceId: row.spaceId }
    await db.insert(fileOrigins).values(origin).onConflictDoNothing()
  }
}
