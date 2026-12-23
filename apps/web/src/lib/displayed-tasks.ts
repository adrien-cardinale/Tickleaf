import type { Project, Task } from "@tickleaf/core"

type Identified = { id: string }

function withoutMissingParent(task: Task, taskIds: ReadonlySet<string>): Task {
  if (task.parentId === null || taskIds.has(task.parentId)) return task
  return { ...task, parentId: null }
}

function withoutMissingProject(task: Task, projectIds: ReadonlySet<string>): Task {
  if (task.projectId === null || projectIds.has(task.projectId)) return task
  return { ...task, projectId: null, sectionId: null }
}

function idsOf(items: readonly Identified[]): Set<string> {
  return new Set(items.map((item) => item.id))
}

export function withOrphansInInbox(tasks: Task[], activeProjects: readonly Project[]): Task[] {
  const taskIds = idsOf(tasks)
  const projectIds = idsOf(activeProjects)
  return tasks.map((task) => withoutMissingProject(withoutMissingParent(task, taskIds), projectIds))
}

let lastTasks: Task[] | undefined
let lastProjects: readonly Project[] | undefined
let lastDisplayed: Task[] | undefined

export function displayedTasks(
  tasks: Task[] | undefined,
  activeProjects: readonly Project[] | undefined,
): Task[] | undefined {
  if (tasks === undefined || activeProjects === undefined) return tasks
  if (lastDisplayed === undefined || tasks !== lastTasks || activeProjects !== lastProjects) {
    lastTasks = tasks
    lastProjects = activeProjects
    lastDisplayed = withOrphansInInbox(tasks, activeProjects)
  }
  return lastDisplayed
}
