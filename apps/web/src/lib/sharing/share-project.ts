import type { Project } from "@tickleaf/core"
import { type Db, projects } from "@tickleaf/db"
import { and, eq, isNull } from "@tickleaf/db/orm"
import { labels } from "@/lib/labels"
import { moveProjectToSpace } from "@/lib/services/projects"
import { requireSpace } from "./spaces"

async function requireProject(db: Db, id: string): Promise<Project> {
  const [project] = await db
    .select()
    .from(projects)
    .where(and(eq(projects.id, id), isNull(projects.deletedAt), isNull(projects.archivedAt)))
  if (!project) throw new Error(labels.errors.projectNotFound(id))
  return project
}

/**
 * Shares a list with everything in it: active subprojects, sections, tasks done or not, subtasks and attachments.
 * They leave the personal log for the one of the space, under new ids. Archived subprojects stay personal, because
 * they are out of sight. A list that sat under another project becomes a top-level one, as that project is not shared.
 */
export async function shareProject(db: Db, projectId: string, spaceId: string): Promise<Project> {
  const project = await requireProject(db, projectId)
  const space = await requireSpace(db, spaceId)
  if (project.spaceId === space.id) return project
  if (project.spaceId !== null) throw new Error(labels.sharing.errors.alreadyShared)
  return (await moveProjectToSpace(db, projectId, space.id)).project
}

/** Gives me a personal copy of a shared list, subprojects included, and takes the list away from the other members. */
export async function stopSharingProject(db: Db, projectId: string): Promise<Project> {
  const project = await requireProject(db, projectId)
  return project.spaceId === null ? project : (await moveProjectToSpace(db, projectId, null)).project
}
