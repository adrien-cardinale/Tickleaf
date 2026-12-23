import {
  cleanLabel,
  MAX_RECURRENCE_INTERVAL,
  type NthWeekday,
  PRIORITIES,
  RECURRENCE_UNITS,
  type Recurrence,
  type RecurrenceRule,
  recurrenceRule,
  type TaskLink,
  type Weekday,
  withLabel,
} from "@tickleaf/core"
import { z } from "zod"
import { safeUrl } from "@/lib/links/safe-link"

export const idField = z.string().min(1)

export const isoDateField = z.iso.date()

export const dueTimeField = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Expected a 24-hour time in the format HH:mm")

export const priorityField = z.literal(PRIORITIES)

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"] as const

const weekdayField = z.enum(WEEKDAYS)

const weekdaysField = z.array(weekdayField).min(1)

export const recurrenceField = z
  .object({
    unit: z
      .enum(RECURRENCE_UNITS)
      .describe(
        '"day", "weekday" (Monday to Friday), "week", "month" or "year". The task repeats every interval units.',
      ),
    interval: z.number().int().min(1).max(MAX_RECURRENCE_INTERVAL).describe("Number of units between occurrences."),
    weekdays: weekdaysField
      .optional()
      .describe('Unit "week" only: the days it repeats on. Without it, the weekday of the due date.'),
    week_start: weekdayField
      .optional()
      .describe('With weekdays: first day of the week when counting every interval weeks. "monday" by default.'),
    nth: z
      .object({
        index: z.literal([1, 2, 3, 4, -1]).describe("1 to 4, or -1 for the last one."),
        weekdays: weekdaysField.describe("Any of these days: Monday to Friday together mean the nth working day."),
      })
      .optional()
      .describe(
        'Units "month" and "year" only: the nth of these weekdays of the month, for example the last Friday. A yearly rule keeps the month of the due date.',
      ),
    until: z.iso.date().optional().describe("Last possible due date, included (YYYY-MM-DD)."),
    remaining: z.number().int().min(1).optional().describe("Occurrences left, the current one included."),
  })
  .refine((rule) => rule.weekdays === undefined || rule.unit === "week", 'weekdays needs the unit "week"')
  .refine((rule) => rule.nth === undefined || ["month", "year"].includes(rule.unit), 'nth needs "month" or "year"')

type RecurrenceInput = z.output<typeof recurrenceField>

function weekdayNumbers(names: readonly (typeof WEEKDAYS)[number][]): Weekday[] {
  return names.map((name) => WEEKDAYS.indexOf(name) as Weekday)
}

function weekdayName(weekday: Weekday): (typeof WEEKDAYS)[number] {
  return WEEKDAYS[weekday]
}

export function ruleFromInput({ weekdays, week_start, nth, ...rest }: RecurrenceInput): RecurrenceRule {
  return recurrenceRule({
    ...rest,
    weekdays: weekdays && weekdayNumbers(weekdays),
    weekStart: week_start && weekdayNumbers([week_start])[0],
    nth: nth && { index: nth.index as NthWeekday["index"], weekdays: weekdayNumbers(nth.weekdays) },
  })
}

export function recurrenceOutput(recurrence: Recurrence): RecurrenceInput {
  const { weekdays, weekStart, nth, ...rest } = recurrenceRule(recurrence)
  return {
    ...rest,
    ...(weekdays && { weekdays: weekdays.map(weekdayName) }),
    ...(weekStart !== undefined && { week_start: weekdayName(weekStart) }),
    ...(nth && { nth: { index: nth.index, weekdays: nth.weekdays.map(weekdayName) } }),
  }
}

export const labelsField = z
  .array(z.string().refine((label) => cleanLabel(label) !== "", "A label needs a name"))
  .transform((labels) => labels.reduce<string[]>(withLabel, []))

export const linksField = z.array(
  z
    .object({
      url: z.string().refine((url) => safeUrl(url) !== null, "Expected an http or https address"),
      title: z.string().default(""),
    })
    .transform(({ url, title }): TaskLink => ({ url: safeUrl(url) ?? url, title, app: "" })),
)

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
  recurrence:
    "Repeat rule. Completing a repeating task moves its due date to the next occurrence instead, until the series ends.",
  labels: 'Free-text labels of the task, such as ["Home", "Errands"]. This is the whole list, not an addition.',
  links: "Web links attached to the task. This is the whole list, not an addition.",
  reminderAt: "Instant of the reminder notification, in ISO 8601 with a time zone, e.g. 2026-12-24T09:00:00+01:00.",
  focusDate: "Puts the task in the Focus view for that day only (YYYY-MM-DD, usually today).",
} as const
