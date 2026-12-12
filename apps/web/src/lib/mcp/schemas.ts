import { MAX_RECURRENCE_INTERVAL, PRIORITIES, RECURRENCE_UNITS } from "@tickleaf/core"
import { z } from "zod"

export const idField = z.string().min(1)

export const isoDateField = z.iso.date()

export const dueTimeField = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Expected a 24-hour time in the format HH:mm")

export const priorityField = z.literal(PRIORITIES)

export const recurrenceField = z.object({
  unit: z
    .enum(RECURRENCE_UNITS)
    .describe('"day", "weekday" (Monday to Friday), "week", "month" or "year". The task repeats every interval units.'),
  interval: z.number().int().min(1).max(MAX_RECURRENCE_INTERVAL).describe("Number of units between occurrences."),
})

export const reminderField = z.iso.datetime({ offset: true })

export const DESCRIPTIONS = {
  taskId: "Task id, as returned by list_tasks or get_task.",
  title: "Task title.",
  description: "Free-text notes of the task.",
  due: "Due date in the format YYYY-MM-DD, in the user's local calendar.",
  dueTime: "Due time in the format HH:mm (24-hour, user's local time). Requires a due date.",
  priority: "Priority from 1 to 4. 1 is the highest (urgent), 4 the lowest and the default.",
  projectId: "Project id from list_projects. Without a project, the task goes to the Inbox.",
  sectionId: "Section id from list_projects. The section must belong to the task's project.",
  parentId: "Id of a top-level task, to create this task as its subtask. Subtasks have no project or section.",
  recurrence: "Repeat rule. Completing a repeating task moves its due date to the next occurrence instead.",
  reminderAt: "Instant of the reminder notification, in ISO 8601 with a time zone, e.g. 2026-12-24T09:00:00+01:00.",
  focusDate: "Puts the task in the Focus view for that day only (YYYY-MM-DD, usually today).",
} as const
