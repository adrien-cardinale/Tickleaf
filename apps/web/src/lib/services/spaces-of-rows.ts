import { type Db, projects, spaces, tasks } from "@tickleaf/db"
import { eq } from "@tickleaf/db/orm"

export async function spaceOfProject(db: Db, projectId: string | null): Promise<string | null> {
  if (projectId === null) return null
  const [project] = await db.select({ spaceId: projects.spaceId }).from(projects).where(eq(projects.id, projectId))
  return project?.spaceId ?? null
}

export async function spaceOfNewTask(
  db: Db,
  { projectId, parentId }: { projectId: string | null; parentId?: string | null },
): Promise<string | null> {
  if (!parentId) return spaceOfProject(db, projectId)
  const [parent] = await db.select({ spaceId: tasks.spaceId }).from(tasks).where(eq(tasks.id, parentId))
  return parent?.spaceId ?? null
}

/** The member I am in a space, or null outside of a space. */
export async function ownMemberIn(db: Db, spaceId: string | null): Promise<string | null> {
  if (spaceId === null) return null
  const [space] = await db.select({ memberId: spaces.memberId }).from(spaces).where(eq(spaces.id, spaceId))
  return space?.memberId ?? null
}
