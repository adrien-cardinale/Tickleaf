import { localDueTime, type Member, type Project, type Task } from "@tickleaf/core"
import { placeLabel, recurrenceLabel } from "@/lib/format"
import { withoutIsolates } from "@/lib/i18n/isolate"
import { labels } from "@/lib/labels"

const SEPARATOR = ";"
const LINE_BREAK = "\r\n"
const BYTE_ORDER_MARK = "﻿"
const NEEDS_QUOTES = /[";\r\n]/
const FORMULA_START = /^[=+\-@\t\r＝＋－＠]/
const NUMBERS = /^[+-]?\d+(\.\d+)?(,[+-]?\d+(\.\d+)?)*$/

/** A spreadsheet runs a cell that starts like a formula: a shared or imported title could send the others away. */
function withoutFormula(value: string): string {
  return FORMULA_START.test(value) && !NUMBERS.test(value) ? `'${value}` : value
}

function escapeCell(cell: string): string {
  const value = withoutFormula(cell)
  return NEEDS_QUOTES.test(value) ? `"${value.replaceAll('"', '""')}"` : value
}

const LIST_SEPARATOR = ", "

type Names = Record<"projects" | "tasks" | "members", ReadonlyMap<string, string>>

function nameOf(names: ReadonlyMap<string, string>, id: string | null): string {
  return id === null ? "" : (names.get(id) ?? "")
}

function taskRow(task: Task, names: Names): string[] {
  const project = nameOf(names.projects, task.projectId) || labels.detail.inbox
  return [
    task.title,
    task.description,
    project,
    nameOf(names.tasks, task.parentId),
    task.due ?? "",
    localDueTime(task) ?? "",
    task.recurrence === null ? "" : withoutIsolates(recurrenceLabel(task.recurrence, task.due)),
    task.place === null ? "" : placeLabel(task.place),
    `P${task.priority}`,
    task.focusDate ?? "",
    task.completedAt === null ? labels.export.open : labels.export.done,
    task.completedAt ?? "",
    task.createdAt,
    task.labels.join(LIST_SEPARATOR),
    task.links.map((link) => link.url).join(LIST_SEPARATOR),
    nameOf(names.members, task.assigneeId),
  ]
}

function namesById(items: readonly { id: string; name: string }[]): Map<string, string> {
  return new Map(items.map((item) => [item.id, item.name]))
}

export function tasksToCsv(
  tasks: readonly Task[],
  projects: readonly Project[],
  members: readonly Member[] = [],
): string {
  const names: Names = {
    projects: namesById(projects),
    tasks: new Map(tasks.map((task) => [task.id, task.title])),
    members: namesById(members),
  }
  const sorted = [...tasks].sort((left, right) => left.createdAt.localeCompare(right.createdAt))
  const rows = [labels.export.columns, ...sorted.map((task) => taskRow(task, names))]
  return BYTE_ORDER_MARK + rows.map((row) => row.map(escapeCell).join(SEPARATOR)).join(LINE_BREAK) + LINE_BREAK
}

export function exportFileName(today: string): string {
  return `tickleaf-${today}.csv`
}
