import { isSameRule, RECURRENCE_UNITS, type RecurrenceRule, type Task } from "@tickleaf/core"
import { recurrenceLabel } from "@/lib/format"

export type RecurrenceOption = { key: string; label: string; rule: RecurrenceRule }

const PRESETS: readonly RecurrenceRule[] = RECURRENCE_UNITS.map((unit) => ({ unit, interval: 1 }))

/** The simple choices, then the rule of the task when it is another one. */
export function recurrenceOptions({ due, recurrence }: Pick<Task, "due" | "recurrence">): RecurrenceOption[] {
  const options = PRESETS.map((rule) => ({ key: rule.unit as string, label: recurrenceLabel(rule), rule }))
  if (recurrence === null || PRESETS.some((rule) => isSameRule(rule, recurrence))) return options
  return [...options, { key: "current", label: recurrenceLabel(recurrence, due), rule: recurrence }]
}

export function currentOptionKey(task: Pick<Task, "due" | "recurrence">): string | null {
  const { recurrence } = task
  if (recurrence === null) return null
  return recurrenceOptions(task).find((option) => isSameRule(option.rule, recurrence))?.key ?? null
}
