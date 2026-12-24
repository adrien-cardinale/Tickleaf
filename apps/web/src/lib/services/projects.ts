import { canMoveProject, DEFAULT_PROJECT_COLOR, descendantIdsOf, type Project, type ProjectColor } from "@tickleaf/core"
import { type Db, type ProjectRow, projects, tasks } from "@tickleaf/db"
import { and, asc, eq, inArray, isNull, max, type SQL } from "@tickleaf/db/orm"
import { labels } from "@/lib/labels"
import { newId, nowIso, touched } from "./clock"
import { type Relocation, relocateProjects, relocateTask } from "./relocation"
import { spaceOfProject } from "./spaces-of-rows"
import type { TaskSnapshot } from "./tasks"
import { undoRelocation } from "./undo-relocation"

export type ProjectCascade = { project: Project; projects: Project[]; movedTasks: TaskSnapshot[] }

/** `id` differs from `project.id` when the project joined a shared list, which gives it a new id. */
export type ProjectMove = {
  project: Project
  id: string
  previousParentId: string | null
  relocation: Relocation | null
}

const activeProjects = and(isNull(projects.archivedAt), isNull(projects.deletedAt))

export async function listProjects(db: Db): Promise<Project[]> {
  return db.select().from(projects).where(activeProjects).orderBy(asc(projects.position), asc(projects.createdAt))
}

async function nextPosition(db: Db): Promise<number> {
  const [row] = await db.select({ value: max(projects.position) }).from(projects)
  return (row?.value ?? -1) + 1
}

export async function createProject(
  db: Db,
  name: string,
  parentId: string | null = null,
  color: ProjectColor = DEFAULT_PROJECT_COLOR,
): Promise<Project> {
  const timestamp = nowIso()
  const project: Project = {
    id: newId(),
    name: name.trim(),
    color,
    parentId,
    position: await nextPosition(db),
    archivedAt: null,
    spaceId: await spaceOfProject(db, parentId),
    source: null,
    createdAt: timestamp,
    updatedAt: timestamp,
  }
  await db.insert(projects).values(project)
  return project
}

export async function findProjectByName(db: Db, name: string): Promise<Project | null> {
  const needle = name.trim().toLowerCase()
  const active = await listProjects(db)
  return active.find((project) => project.name.toLowerCase() === needle) ?? null
}

export async function findOrCreateProject(
  db: Db,
  name: string,
  color: ProjectColor = DEFAULT_PROJECT_COLOR,
): Promise<{ project: Project; created: boolean }> {
  const existing = await findProjectByName(db, name)
  if (existing) return { project: existing, created: false }
  return { project: await createProject(db, name, null, color), created: true }
}

export async function renameProject(db: Db, id: string, name: string): Promise<void> {
  await db
    .update(projects)
    .set({ name: name.trim(), ...touched() })
    .where(eq(projects.id, id))
}

export async function setProjectColor(db: Db, id: string, color: ProjectColor): Promise<void> {
  await db
    .update(projects)
    .set({ color, ...touched() })
    .where(eq(projects.id, id))
}

async function activeSubtree(db: Db, id: string): Promise<ProjectRow[]> {
  const rows = await projectWithDescendants(db, id, activeProjects)
  return [...rows.filter((row) => row.id === id), ...rows.filter((row) => row.id !== id)]
}

/** Re-creates a project and its active subprojects in another space, or as personal ones, and returns the copy. */
export async function moveProjectToSpace(
  db: Db,
  id: string,
  spaceId: string | null,
  parentId: string | null = null,
): Promise<{ project: Project; relocation: Relocation }> {
  return db.transaction(async (tx) => {
    const relocation = await relocateProjects(tx, await activeSubtree(tx, id), spaceId, parentId)
    const [project] = await tx
      .select()
      .from(projects)
      .where(eq(projects.id, relocation.projects[0]?.[1] ?? ""))
    if (!project) throw new Error(labels.errors.projectNotFound(id))
    return { project, relocation }
  })
}

export async function moveProject(db: Db, id: string, parentId: string | null): Promise<ProjectMove | null> {
  const active = await listProjects(db)
  const project = active.find((candidate) => candidate.id === id)
  if (!project || !canMoveProject(active, id, parentId)) return null
  const previousParentId = project.parentId
  const spaceId = parentId === null ? project.spaceId : await spaceOfProject(db, parentId)
  if (spaceId !== project.spaceId) {
    // Moving a shared list elsewhere would take it away from the other members: that is "stop sharing", never a move.
    if (project.spaceId !== null) throw new Error(labels.sharing.errors.sharedListMove)
    const { project: moved, relocation } = await moveProjectToSpace(db, id, spaceId, parentId)
    return { project, id: moved.id, previousParentId, relocation }
  }
  await db
    .update(projects)
    .set({ parentId, ...touched() })
    .where(eq(projects.id, id))
  return { project, id, previousParentId, relocation: null }
}

export async function undoProjectMove(db: Db, move: ProjectMove): Promise<void> {
  if (move.relocation) await undoRelocation(db, move.relocation)
  else await moveProject(db, move.id, move.previousParentId)
}

async function projectWithDescendants(db: Db, id: string, scope: SQL | undefined): Promise<ProjectRow[]> {
  const candidates = await db.select().from(projects).where(scope)
  const root = candidates.find((candidate) => candidate.id === id)
  if (!root) return []
  const sameSpace = candidates.filter((candidate) => candidate.spaceId === root.spaceId)
  const ids = new Set([id, ...descendantIdsOf(sameSpace, id)])
  return sameSpace.filter((candidate) => ids.has(candidate.id))
}

const INBOX = { projectId: null, sectionId: null }

// The inbox is personal: a task leaving a shared list for it is re-created there and disappears for the other members.
async function moveTasksToInbox(db: Db, scope: SQL | undefined, timestamp: string): Promise<TaskSnapshot[]> {
  const movedTasks = await db.select().from(tasks).where(scope)
  await db
    .update(tasks)
    .set({ ...INBOX, ...touched(timestamp) })
    .where(and(scope, isNull(tasks.spaceId)))
  const snapshots: TaskSnapshot[] = []
  for (const task of movedTasks) {
    if (task.spaceId === null) snapshots.push({ ...task, changed: Object.keys(INBOX) })
    else snapshots.push({ ...task, relocation: await relocateTask(db, task, null, INBOX) })
  }
  return snapshots
}

type ProjectStamp = { archivedAt: string } | { deletedAt: string }

type CascadeRule = {
  projectScope: SQL | undefined
  taskScope: (projectIds: string[]) => SQL | undefined
  stamp: (timestamp: string) => ProjectStamp
}

const archiveRule: CascadeRule = {
  projectScope: activeProjects,
  taskScope: (projectIds) =>
    and(inArray(tasks.projectId, projectIds), isNull(tasks.completedAt), isNull(tasks.deletedAt)),
  stamp: (timestamp) => ({ archivedAt: timestamp }),
}

const removeRule: CascadeRule = {
  projectScope: isNull(projects.deletedAt),
  taskScope: (projectIds) => and(inArray(tasks.projectId, projectIds), isNull(tasks.deletedAt)),
  stamp: (timestamp) => ({ deletedAt: timestamp }),
}

function cascade(db: Db, id: string, rule: CascadeRule): Promise<ProjectCascade | null> {
  return db.transaction(async (tx) => {
    const affected = await projectWithDescendants(tx, id, rule.projectScope)
    const project = affected.find((candidate) => candidate.id === id)
    if (!project) return null
    const timestamp = nowIso()
    const projectIds = affected.map((candidate) => candidate.id)
    const movedTasks = await moveTasksToInbox(tx, rule.taskScope(projectIds), timestamp)
    await tx
      .update(projects)
      .set({ ...rule.stamp(timestamp), ...touched(timestamp) })
      .where(inArray(projects.id, projectIds))
    return { project, projects: affected, movedTasks }
  })
}

export function archiveProject(db: Db, id: string): Promise<ProjectCascade | null> {
  return cascade(db, id, archiveRule)
}

export function removeProject(db: Db, id: string): Promise<ProjectCascade | null> {
  return cascade(db, id, removeRule)
}

// Only what archiving or removing changed: the other members may have renamed the project meanwhile.
export async function restoreProject(db: Db, project: Project): Promise<void> {
  const [current] = await db.select({ id: projects.id }).from(projects).where(eq(projects.id, project.id))
  const restored = { archivedAt: project.archivedAt, deletedAt: null, ...touched() }
  if (current) await db.update(projects).set(restored).where(eq(projects.id, project.id))
  else if (project.spaceId === null) await db.insert(projects).values({ ...project, ...restored })
}

export async function restoreProjects(db: Db, snapshots: readonly Project[]): Promise<void> {
  for (const snapshot of snapshots) await restoreProject(db, snapshot)
}
