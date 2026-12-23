import { type IsoDate, matchKnownLabels, type Project, type QuickAddResult, type Task, withLabel } from "@tickleaf/core"
import type { Db } from "@tickleaf/db"
import { findOrCreateProject } from "./projects"
import { listLabelNames } from "./task-labels"
import { createTask } from "./tasks"

export type QuickAddDefaults = {
  due: IsoDate | null
  projectId: string | null
  sectionId: string | null
  labels?: string[]
}

export type QuickAddOutcome = { task: Task; project: Project | null; createdProject: Project | null }

async function labelsOf(db: Db, parsed: QuickAddResult, defaults: QuickAddDefaults): Promise<string[]> {
  const named = parsed.labels === undefined ? [] : matchKnownLabels(parsed.labels, await listLabelNames(db))
  return named.reduce(withLabel, defaults.labels ?? [])
}

export async function addQuickTask(
  db: Db,
  parsed: QuickAddResult,
  defaults: QuickAddDefaults,
): Promise<QuickAddOutcome> {
  const assigned = parsed.projectName === null ? null : await findOrCreateProject(db, parsed.projectName)
  const projectId = assigned?.project.id ?? defaults.projectId
  const task = await createTask(db, {
    title: parsed.title,
    due: parsed.due ?? defaults.due,
    dueTime: parsed.dueTime,
    priority: parsed.priority,
    recurrence: parsed.recurrence,
    focusDate: parsed.focusDate,
    labels: await labelsOf(db, parsed, defaults),
    projectId,
    sectionId: projectId === defaults.projectId ? defaults.sectionId : null,
  })
  return {
    task,
    project: assigned?.project ?? null,
    createdProject: assigned?.created ? assigned.project : null,
  }
}
