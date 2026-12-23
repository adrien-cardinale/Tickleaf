import type { Project, Task } from "@tickleaf/core"

type Placed = { id: string; spaceId: string | null }
type SpaceById = ReadonlyMap<string, string | null>

// A parent or a project of another space counts as missing: a member of two spaces must not slip tasks from one into
// the other.
function withoutMissingParent(task: Task, spaceOfTasks: SpaceById): Task {
  if (task.parentId === null || spaceOfTasks.get(task.parentId) === task.spaceId) return task
  return { ...task, parentId: null }
}

function withoutMissingProject(task: Task, spaceOfProjects: SpaceById): Task {
  if (task.projectId === null || spaceOfProjects.get(task.projectId) === task.spaceId) return task
  return { ...task, projectId: null, sectionId: null }
}

function spaceById(items: readonly Placed[]): SpaceById {
  return new Map(items.map((item) => [item.id, item.spaceId]))
}

export function withOrphansInInbox(tasks: Task[], activeProjects: readonly Project[]): Task[] {
  const spaceOfTasks = spaceById(tasks)
  const spaceOfProjects = spaceById(activeProjects)
  return tasks.map((task) => withoutMissingProject(withoutMissingParent(task, spaceOfTasks), spaceOfProjects))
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
