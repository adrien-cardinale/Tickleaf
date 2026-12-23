import {
  buildTodayView,
  buildUpcomingView,
  compareCompleted,
  hasLabel,
  isOpen,
  isSubtask,
  matchesSearch,
  sortManually,
  sortTasks,
  subtasksOf,
  type Task,
  todayIso,
} from "@tickleaf/core"
import type { Db } from "@tickleaf/db"
import { z } from "zod"
import { withOrphansInInbox } from "@/lib/displayed-tasks"
import { listProjects } from "@/lib/services/projects"
import { listSections } from "@/lib/services/sections"
import { listAllTasks } from "@/lib/services/tasks"
import type { McpDataAccess } from "./data-access"
import { projectOutput, taskOutput } from "./output"
import { DESCRIPTIONS, idField } from "./schemas"
import { defineTool, type McpTool } from "./tool"

const TASK_VIEWS = ["all", "inbox", "today", "upcoming"] as const

type TaskView = (typeof TASK_VIEWS)[number]

const DEFAULT_LIMIT = 100

const MAX_LIMIT = 500

const READ_ONLY = { readOnlyHint: true, openWorldHint: false } as const

async function listDisplayedTasks(db: Db): Promise<Task[]> {
  return withOrphansInInbox(await listAllTasks(db), await listProjects(db))
}

function openFirst(tasks: readonly Task[], sortOpen: (open: Task[]) => Task[]): Task[] {
  const completed = tasks.filter((task) => !isOpen(task)).sort(compareCompleted)
  return [...sortOpen(tasks.filter(isOpen)), ...completed]
}

function selectView(view: TaskView, tasks: readonly Task[], includeCompleted: boolean, now: Date): Task[] {
  const open = tasks.filter(isOpen)
  const candidates = includeCompleted ? tasks : open
  switch (view) {
    case "today": {
      const { overdue, today } = buildTodayView(open, now)
      return [...overdue, ...today]
    }
    case "upcoming": {
      const { days, later } = buildUpcomingView(open, todayIso(now))
      return [...days.flatMap((day) => day.tasks), ...later]
    }
    case "inbox":
      return openFirst(
        candidates.filter((task) => task.projectId === null),
        (inbox) => sortManually(inbox),
      )
    case "all":
      return openFirst(candidates, (all) => sortTasks(all))
  }
}

function subtaskCounts(tasks: readonly Task[]): Map<string, number> {
  const counts = new Map<string, number>()
  for (const task of tasks) {
    if (task.parentId !== null) counts.set(task.parentId, (counts.get(task.parentId) ?? 0) + 1)
  }
  return counts
}

function listProjectsTool(access: McpDataAccess): McpTool {
  return defineTool({
    name: "list_projects",
    title: "List projects",
    description:
      "List the active projects with their sections, in sidebar order. Archived and deleted projects are left out: archiving a project moves its open tasks to the Inbox. Use the ids to filter, create or move tasks.",
    annotations: READ_ONLY,
    input: z.object({}),
    run: async () => {
      const { projects, sections } = await access.read(async (db) => ({
        projects: await listProjects(db),
        sections: await listSections(db),
      }))
      return { projects: projects.map((project) => projectOutput(project, sections)) }
    },
  })
}

const listTasksInput = z.object({
  view: z
    .enum(TASK_VIEWS)
    .default("all")
    .describe(
      '"all": every task, sorted by priority then due date. "inbox": tasks without an active project, in manual order. "today": overdue tasks, then tasks due today. "upcoming": tasks due after today, by date.',
    ),
  project_id: idField.optional().describe("Only tasks of this project (subprojects are not included)."),
  search: z.string().optional().describe("Case-insensitive text to find in the title, the description or the labels."),
  label: z.string().optional().describe("Only tasks with this label, whatever its case."),
  include_completed: z
    .boolean()
    .default(false)
    .describe('Also list completed tasks, after the open ones. Applies to the "all" and "inbox" views only.'),
  limit: z.number().int().min(1).max(MAX_LIMIT).default(DEFAULT_LIMIT).describe("Maximum number of tasks returned."),
})

function listTasksTool(access: McpDataAccess): McpTool {
  return defineTool({
    name: "list_tasks",
    title: "List tasks",
    description:
      "List top-level tasks (subtasks are left out; subtask_count tells how many a task has, get_task returns them). Dates are YYYY-MM-DD and times HH:mm in the user's local time. Priority 1 is the highest, 4 the lowest. total is the number of matching tasks before the limit.",
    annotations: READ_ONLY,
    input: listTasksInput,
    run: async ({ view, project_id, search, label, include_completed, limit }) => {
      const now = access.now()
      const tasks = await access.read(listDisplayedTasks)
      const counts = subtaskCounts(tasks)
      const matching = tasks.filter(
        (task) =>
          !isSubtask(task) &&
          matchesSearch(task, search ?? "") &&
          (label === undefined || hasLabel(task, label)) &&
          (project_id === undefined || task.projectId === project_id),
      )
      const selected = selectView(view, matching, include_completed, now)
      return {
        total: selected.length,
        tasks: selected
          .slice(0, limit)
          .map((task) => ({ ...taskOutput(task, now), subtask_count: counts.get(task.id) ?? 0 })),
      }
    },
  })
}

function getTaskTool(access: McpDataAccess): McpTool {
  return defineTool({
    name: "get_task",
    title: "Get a task",
    description: "Get one task by id, with its subtasks in their manual order.",
    annotations: READ_ONLY,
    input: z.object({ id: idField.describe(DESCRIPTIONS.taskId) }),
    run: async ({ id }) => {
      const now = access.now()
      const tasks = await access.read(listDisplayedTasks)
      const task = tasks.find((candidate) => candidate.id === id)
      if (!task) throw new Error(`Task not found: ${id}`)
      return { ...taskOutput(task, now), subtasks: subtasksOf(tasks, id).map((subtask) => taskOutput(subtask, now)) }
    },
  })
}

export function readTools(access: McpDataAccess): McpTool[] {
  return [listProjectsTool(access), listTasksTool(access), getTaskTool(access)]
}
