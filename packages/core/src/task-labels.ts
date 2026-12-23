import type { Task } from "./types"

export type LabelCount = { name: string; open: number }

type Labelled = Pick<Task, "labels">

/** Two labels are the same whatever their case. */
export function labelKey(label: string): string {
  return label.trim().toLowerCase()
}

export function cleanLabel(text: string): string {
  return text.replace(/\s+/g, " ").trim().replace(/^@/, "").trim()
}

export function hasLabel(task: Labelled, label: string): boolean {
  const key = labelKey(label)
  return task.labels.some((candidate) => labelKey(candidate) === key)
}

export function withLabel(labels: readonly string[], label: string): string[] {
  const name = cleanLabel(label)
  return name === "" || hasLabel({ labels: [...labels] }, name) ? [...labels] : [...labels, name]
}

export function withoutLabel(labels: readonly string[], label: string): string[] {
  const key = labelKey(label)
  return labels.filter((candidate) => labelKey(candidate) !== key)
}

/** The labels in use, in alphabetical order, with the number of open tasks of each. */
export function countLabels(tasks: readonly (Labelled & Pick<Task, "completedAt">)[]): LabelCount[] {
  const counts = new Map<string, LabelCount>()
  for (const { labels, completedAt } of tasks) {
    for (const label of labels) {
      const count = counts.get(labelKey(label)) ?? { name: label, open: 0 }
      if (completedAt === null) count.open += 1
      counts.set(labelKey(label), count)
    }
  }
  return [...counts.values()].sort((a, b) => a.name.localeCompare(b.name))
}

/** The spelling already in use, so that "@maison" joins the label "Maison". */
export function matchKnownLabels(labels: readonly string[], known: readonly string[]): string[] {
  const spellings = new Map(known.map((label) => [labelKey(label), label]))
  return labels.map((label) => spellings.get(labelKey(label)) ?? label)
}
