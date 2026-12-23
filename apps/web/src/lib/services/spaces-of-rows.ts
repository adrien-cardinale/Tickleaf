import { type Db, projects, tasks } from "@tickleaf/db"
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
