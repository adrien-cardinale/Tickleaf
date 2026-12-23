import { type IsoDate, type Task, todayIso } from "@tickleaf/core"
import type { Db } from "@tickleaf/db"
import { z } from "zod"
import {
  completeTask,
  createTask,
  deleteTask,
  idAfterChange,
  reopenTask,
  type TaskPatch,
  updateTask,
} from "@/lib/services/tasks"
import type { McpDataAccess } from "./data-access"
import { taskOutput } from "./output"
import { movedPlacement, newTaskPlacement, requireTask } from "./placement"
import {
  DESCRIPTIONS,
  dueTimeField,
  idField,
  isoDateField,
  labelsField,
  linksField,
  priorityField,
  recurrenceField,
  reminderField,
  ruleFromInput,
} from "./schemas"
import { defineTool, type McpTool } from "./tool"

const DUE_TIME_WITHOUT_DUE = "due_time needs a due date: pass due as well"

const titleField = z.string().trim().min(1)

const idInput = z.object({ id: idField.describe(DESCRIPTIONS.taskId) })

function toInstant(value: string): string {
  return new Date(value).toISOString()
}

function definedOnly<Value extends object>(value: Value): Partial<Value> {
  return Object.fromEntries(Object.entries(value).filter(([, field]) => field !== undefined)) as Partial<Value>
}

function checkDueTime(due: IsoDate | null, dueTime: string | null | undefined): void {
  if (dueTime !== undefined && dueTime !== null && due === null) throw new Error(DUE_TIME_WITHOUT_DUE)
}

const createTaskInput = z.object({
  title: titleField.describe(DESCRIPTIONS.title),
  description: z.string().optional().describe(DESCRIPTIONS.description),
  due: isoDateField.optional().describe(DESCRIPTIONS.due),
  due_time: dueTimeField.optional().describe(DESCRIPTIONS.dueTime),
  priority: priorityField.optional().describe(DESCRIPTIONS.priority),
  project_id: idField.optional().describe(DESCRIPTIONS.projectId),
  section_id: idField
    .optional()
    .describe(`${DESCRIPTIONS.sectionId} Without project_id, the task goes to the section's project.`),
  parent_id: idField.optional().describe(DESCRIPTIONS.parentId),
  recurrence: recurrenceField.optional().describe(DESCRIPTIONS.recurrence),
  labels: labelsField.optional().describe(DESCRIPTIONS.labels),
  links: linksField.optional().describe(DESCRIPTIONS.links),
  reminder_at: reminderField.optional().describe(DESCRIPTIONS.reminderAt),
  focus_date: isoDateField.optional().describe(DESCRIPTIONS.focusDate),
})

type CreateTaskInput = z.output<typeof createTaskInput>

async function insertTask(db: Db, input: CreateTaskInput): Promise<Task> {
  const placement = await newTaskPlacement(db, input)
  const created = await createTask(db, {
    title: input.title,
    description: input.description,
    due: input.due ?? null,
    dueTime: input.due_time ?? null,
    priority: input.priority,
    recurrence: input.recurrence === undefined ? null : ruleFromInput(input.recurrence),
    labels: input.labels,
    links: input.links,
    focusDate: input.focus_date ?? null,
    ...placement,
  })
  if (input.reminder_at !== undefined) await updateTask(db, created.id, { reminderAt: toInstant(input.reminder_at) })
  return requireTask(db, created.id)
}

function createTaskTool(access: McpDataAccess): McpTool {
  return defineTool({
    name: "create_task",
    title: "Create a task",
    description:
      "Create a task and return it. Without project_id, section_id or parent_id, the task goes to the Inbox. Call list_projects first to get project and section ids.",
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    input: createTaskInput,
    run: async (input) => {
      checkDueTime(input.due ?? null, input.due_time)
      const now = access.now()
      return taskOutput(await access.write((db) => insertTask(db, input)), now)
    },
  })
}

const updateTaskInput = z.object({
  id: idField.describe(DESCRIPTIONS.taskId),
  title: titleField.optional().describe(DESCRIPTIONS.title),
  description: z.string().optional().describe(DESCRIPTIONS.description),
  due: isoDateField
    .nullable()
    .optional()
    .describe(`${DESCRIPTIONS.due} null removes the due date, and the due time with it.`),
  due_time: dueTimeField.nullable().optional().describe(`${DESCRIPTIONS.dueTime} null removes the due time.`),
  priority: priorityField.optional().describe(DESCRIPTIONS.priority),
  project_id: idField
    .nullable()
    .optional()
    .describe(`${DESCRIPTIONS.projectId} null moves the task to the Inbox. Changing the project clears the section.`),
  section_id: idField
    .nullable()
    .optional()
    .describe(`${DESCRIPTIONS.sectionId} null removes the section. Without project_id, the task follows the section.`),
  recurrence: recurrenceField.nullable().optional().describe(`${DESCRIPTIONS.recurrence} null stops repeating.`),
  labels: labelsField.optional().describe(DESCRIPTIONS.labels),
  links: linksField.optional().describe(DESCRIPTIONS.links),
  reminder_at: reminderField.nullable().optional().describe(`${DESCRIPTIONS.reminderAt} null removes the reminder.`),
  focus_date: isoDateField.nullable().optional().describe(`${DESCRIPTIONS.focusDate} null removes the focus.`),
})

type UpdateTaskInput = z.output<typeof updateTaskInput>

function reminderPatch(value: string | null | undefined): string | null | undefined {
  return typeof value === "string" ? toInstant(value) : value
}

async function patchTask(db: Db, input: UpdateTaskInput): Promise<Task> {
  const task = await requireTask(db, input.id)
  checkDueTime(input.due === undefined ? task.due : input.due, input.due_time)
  const patch: TaskPatch = definedOnly({
    title: input.title,
    description: input.description,
    due: input.due,
    dueTime: input.due_time,
    priority: input.priority,
    recurrence: input.recurrence && ruleFromInput(input.recurrence),
    labels: input.labels,
    links: input.links,
    reminderAt: reminderPatch(input.reminder_at),
    focusDate: input.focus_date,
    ...(await movedPlacement(db, task, input)),
  })
  if (Object.keys(patch).length === 0) throw new Error("Nothing to update: pass at least one field besides id")
  return requireTask(db, idAfterChange(await updateTask(db, input.id, patch)))
}

function updateTaskTool(access: McpDataAccess): McpTool {
  return defineTool({
    name: "update_task",
    title: "Update a task",
    description:
      "Change fields of a task and return it. Omitted fields stay unchanged; null clears a field where allowed. Moving the due date moves the reminder with it, unless reminder_at is passed too. Moving a task into or out of a shared list gives it a new id: use the returned one.",
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    input: updateTaskInput,
    run: async (input) => {
      const now = access.now()
      return taskOutput(await access.write((db) => patchTask(db, input)), now)
    },
  })
}

function completeTaskTool(access: McpDataAccess): McpTool {
  return defineTool({
    name: "complete_task",
    title: "Complete a task",
    description:
      "Mark a task as done, with its open subtasks, and return it. A repeating task stays open: its due date moves to the next occurrence and its subtasks reopen, except on the last occurrence of the series. A completed task is returned unchanged.",
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    input: idInput,
    run: async ({ id }) => {
      const now = access.now()
      const task = await access.write(async (db) => {
        const current = await requireTask(db, id)
        if (current.completedAt === null) await completeTask(db, id, todayIso(now))
        return requireTask(db, id)
      })
      return taskOutput(task, now)
    },
  })
}

function reopenTaskTool(access: McpDataAccess): McpTool {
  return defineTool({
    name: "reopen_task",
    title: "Reopen a task",
    description: "Mark a completed task as open again and return it. An open task is returned unchanged.",
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    input: idInput,
    run: async ({ id }) => {
      const now = access.now()
      const task = await access.write(async (db) => {
        const current = await requireTask(db, id)
        if (current.completedAt !== null) await reopenTask(db, id)
        return requireTask(db, id)
      })
      return taskOutput(task, now)
    },
  })
}

function deleteTaskTool(access: McpDataAccess): McpTool {
  return defineTool({
    name: "delete_task",
    title: "Delete a task",
    description:
      "Delete a task and its subtasks. The deletion syncs to the user's other devices. Returns the ids of the deleted tasks.",
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    input: idInput,
    run: async ({ id }) => {
      const deleted = await access.write(async (db) => {
        await requireTask(db, id)
        return deleteTask(db, id)
      })
      return { deleted_ids: deleted.map((task) => task.id) }
    },
  })
}

export function writeTools(access: McpDataAccess): McpTool[] {
  return [
    createTaskTool(access),
    updateTaskTool(access),
    completeTaskTool(access),
    reopenTaskTool(access),
    deleteTaskTool(access),
  ]
}
