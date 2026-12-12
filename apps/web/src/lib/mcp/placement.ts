import type { Project, Section, Task } from "@tickleaf/core"
import type { Db } from "@tickleaf/db"
import { listProjects } from "@/lib/services/projects"
import { listSections } from "@/lib/services/sections"
import { getTask } from "@/lib/services/tasks"

export type Placement = { projectId: string | null; sectionId: string | null; parentId: string | null }

export type PlacementInput = { project_id?: string | null; section_id?: string | null; parent_id?: string }

export async function requireTask(db: Db, id: string): Promise<Task> {
  const task = await getTask(db, id)
  if (!task) throw new Error(`Task not found: ${id}`)
  return task
}

async function requireProject(db: Db, id: string): Promise<Project> {
  const project = (await listProjects(db)).find((candidate) => candidate.id === id)
  if (!project) throw new Error(`Project not found or archived: ${id}`)
  return project
}

async function requireSection(db: Db, id: string): Promise<Section> {
  const section = (await listSections(db)).find((candidate) => candidate.id === id)
  if (!section) throw new Error(`Section not found: ${id}`)
  return section
}

async function requireParent(db: Db, id: string): Promise<Task> {
  const parent = await requireTask(db, id)
  if (parent.parentId !== null) throw new Error("A subtask cannot have subtasks: choose a top-level task as parent_id")
  return parent
}

function checkSectionInProject(section: Section | null, projectId: string | null): void {
  if (section !== null && section.projectId !== projectId) {
    throw new Error(`Section ${section.id} does not belong to project ${projectId ?? "Inbox"}`)
  }
}

async function sectionOrNull(db: Db, id: string | null | undefined): Promise<Section | null> {
  return id ? requireSection(db, id) : null
}

export async function newTaskPlacement(db: Db, input: PlacementInput): Promise<Placement> {
  if (input.parent_id !== undefined) {
    if (input.project_id || input.section_id) {
      throw new Error("A subtask follows its parent: omit project_id and section_id with parent_id")
    }
    await requireParent(db, input.parent_id)
    return { projectId: null, sectionId: null, parentId: input.parent_id }
  }
  const section = await sectionOrNull(db, input.section_id)
  const projectId = input.project_id ?? section?.projectId ?? null
  if (projectId !== null) await requireProject(db, projectId)
  checkSectionInProject(section, projectId)
  return { projectId, sectionId: section?.id ?? null, parentId: null }
}

export async function movedPlacement(
  db: Db,
  task: Task,
  input: PlacementInput,
): Promise<Partial<Pick<Task, "projectId" | "sectionId">>> {
  if (input.project_id === undefined && input.section_id === undefined) return {}
  if (task.parentId !== null) throw new Error("A subtask follows its parent: project_id and section_id cannot change")
  const section = await sectionOrNull(db, input.section_id)
  const projectId = input.project_id !== undefined ? input.project_id : (section?.projectId ?? task.projectId)
  if (projectId !== null && projectId !== task.projectId) await requireProject(db, projectId)
  checkSectionInProject(section, projectId)
  return {
    ...(input.project_id !== undefined || section !== null ? { projectId } : {}),
    ...(input.section_id !== undefined ? { sectionId: input.section_id } : {}),
  }
}
