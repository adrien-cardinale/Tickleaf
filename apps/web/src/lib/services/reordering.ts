import { compareManual, sortManually, type Task } from "@tickleaf/core"

export type PositionedTask = Pick<Task, "id" | "position" | "createdAt">

export type PositionChange = Pick<Task, "id" | "position">

function longestNonDecreasing(values: readonly number[]): Set<number> {
  const lengths: number[] = []
  const previous: number[] = []
  let last = -1
  for (const [index, value] of values.entries()) {
    let best = -1
    for (let candidate = 0; candidate < index; candidate += 1) {
      if ((values[candidate] ?? 0) <= value && (lengths[candidate] ?? 0) > (lengths[best] ?? 0)) best = candidate
    }
    previous.push(best)
    lengths.push((lengths[best] ?? 0) + 1)
    if ((lengths[index] ?? 0) > (lengths[last] ?? 0)) last = index
  }
  const kept = new Set<number>()
  for (let index = last; index >= 0; index = previous[index] ?? -1) kept.add(index)
  return kept
}

function requiredGap(before: PositionedTask, after: PositionedTask): number {
  return compareManual({ ...before, position: 0 }, { ...after, position: 0 }) < 0 ? 0 : 1
}

function minimalOffsets(sequence: readonly PositionedTask[]): number[] {
  let offset = 0
  return sequence.map((task, index) => {
    const before = sequence[index - 1]
    if (before) offset += requiredGap(before, task)
    return offset
  })
}

export function positionChanges(sequence: readonly PositionedTask[]): PositionChange[] {
  const offsets = minimalOffsets(sequence)
  const bases = sequence.map((task, index) => task.position - (offsets[index] ?? 0))
  const kept = longestNonDecreasing(bases)
  let base = bases[Math.min(...kept)] ?? 0
  return sequence.flatMap((task, index) => {
    if (kept.has(index)) base = bases[index] ?? base
    const position = base + (offsets[index] ?? 0)
    return position === task.position ? [] : [{ id: task.id, position }]
  })
}

export function insertAmongSiblings<T extends PositionedTask>(ordered: readonly T[], siblings: readonly T[]): T[] {
  const current = sortManually(siblings)
  const ranks = new Map(current.map((task, index) => [task.id, index]))
  const kept = longestNonDecreasing(ordered.map((task) => ranks.get(task.id) ?? 0))
  const leading: T[] = []
  const groups = new Map<string, T[]>()
  let group = leading
  for (const [index, task] of ordered.entries()) {
    if (kept.has(index)) {
      group = groups.size === 0 ? [...leading, task] : [task]
      groups.set(task.id, group)
    } else group.push(task)
  }
  const orderedIds = new Set(ordered.map((task) => task.id))
  return current.flatMap((task) => groups.get(task.id) ?? (orderedIds.has(task.id) ? [] : [task]))
}
