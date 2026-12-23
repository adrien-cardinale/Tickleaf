import {
  type CommonField,
  type CopiedTask,
  canonical,
  changedInSource,
  createdInSource,
  normalizedText,
  type Reads,
  readOf,
  stampOf,
  type TaskNode,
  textSimilarity,
  timeOf,
} from "./list-copy"

export type TaskPair = { shared: TaskNode | null; mine: TaskNode | null }

/** Two tasks kept apart, that may be one. */
export type AmbiguousTasks = { sharedId: string; mineId: string }

export type TaskPairing = { pairs: TaskPair[]; ambiguous: AmbiguousTasks[] }

const UNDATED = "undated"

// Beyond this, comparing every task of a group with every other is too slow: they are taken in order.
const MAX_COMPARISONS = 40_000

/** Above this score, two tasks created at the same instant are the same one. */
const LIKELY = 1

/** For the last ones of such a group: how much better than any other pair the best one has to be. */
const CLEAR_LEAD = 0.2

const SAME_RANK = 0.25
const SAME_POSITION = 1
const SAME_VERSION = 0.75
const GONE = -1

function keyBy(nodes: Iterable<TaskNode>, keyOf: (node: TaskNode) => string | null): Map<string, TaskNode[]> {
  const groups = new Map<string, TaskNode[]>()
  for (const node of nodes) {
    const key = keyOf(node)
    if (key === null) continue
    const group = groups.get(key)
    if (group) group.push(node)
    else groups.set(key, [node])
  }
  return groups
}

function isUntouched(task: CopiedTask, field: string): boolean {
  return task.source !== null && !stampOf(task, field).edited
}

/** A repeating task is in the group: the others may be its completed occurrences, created with it. */
function isSeries(nodes: readonly TaskNode[]): boolean {
  return nodes.some(({ task }) => task.recurrence !== null)
}

function isOccurrence(task: CopiedTask): boolean {
  return task.recurrence === null && task.completedAt !== null
}

function areBothUntouched(a: CopiedTask, b: CopiedTask, field: string): boolean {
  return isUntouched(a, field) && isUntouched(b, field)
}

/** A repeating task and one of its past occurrences, or two occurrences completed on different days. */
function areOccurrences(a: CopiedTask, b: CopiedTask, series: boolean): boolean {
  if (!series || !areBothUntouched(a, b, "completedAt") || !areBothUntouched(a, b, "recurrence")) return false
  if (isOccurrence(a) && isOccurrence(b)) return timeOf(a.completedAt) !== timeOf(b.completedAt)
  return (isOccurrence(a) && b.recurrence !== null) || (isOccurrence(b) && a.recurrence !== null)
}

const COMPARED: readonly { field: CommonField; weight: number; none?: unknown }[] = [
  { field: "description", weight: 1.5, none: "" },
  { field: "due", weight: 1, none: null },
  { field: "labels", weight: 0.75 },
  { field: "priority", weight: 0.5, none: 4 },
  { field: "recurrence", weight: 1.5, none: null },
  { field: "completedAt", weight: 3, none: null },
]

function isEmpty(value: unknown, none: unknown): boolean {
  return value === none || (Array.isArray(value) && value.length === 0)
}

/** Unchanged in the source between the two readings: the same task would show the same values. */
function isSameVersion(a: CopiedTask, b: CopiedTask): boolean {
  const changedAt = changedInSource(a)
  return changedAt !== null && changedAt === changedInSource(b)
}

function contentScore(a: CopiedTask, b: CopiedTask): number {
  const penalty = isSameVersion(a, b) ? 3 : 0.25
  let score = 0
  for (const { field, weight, none } of COMPARED) {
    if (canonical(a[field]) === canonical(b[field])) score += isEmpty(a[field], none) ? 0 : weight
    else if (areBothUntouched(a, b, field)) score -= penalty
  }
  return score
}

function titleScore(a: CopiedTask, b: CopiedTask): number {
  const similarity = textSimilarity(normalizedText(a.title), normalizedText(b.title))
  // A title rewritten on one side says little, even when it happens to be the title of another task.
  if (isUntouched(a, "title") !== isUntouched(b, "title")) return similarity
  if (similarity === 1) return 3
  return isSameVersion(a, b) && areBothUntouched(a, b, "title") ? -3 : 2 * similarity
}

function stepKey({ task }: TaskNode): string {
  return `${createdInSource(task)}/${normalizedText(task.title)}`
}

function stepsScore(a: TaskNode, b: TaskNode): number {
  if (a.children.length === 0 && b.children.length === 0) return 0
  if (a.children.length === 0 || b.children.length === 0) return -1
  const known = new Set(a.children.map(stepKey))
  const common = b.children.filter((step) => known.has(stepKey(step))).length
  return (4 * common) / Math.max(a.children.length, b.children.length)
}

/** How alike two tasks created at the same instant are. */
function likeness(a: TaskNode, b: TaskNode): number {
  return titleScore(a.task, b.task) + contentScore(a.task, b.task) + stepsScore(a, b)
}

function placeScore(a: CopiedTask, b: CopiedTask): number {
  const isSamePosition = a.position === b.position && areBothUntouched(a, b, "position")
  return (isSamePosition ? SAME_POSITION : 0) + (isSameVersion(a, b) ? SAME_VERSION : 0)
}

function inOrder(nodes: readonly TaskNode[]): TaskNode[] {
  const rank = ({ task }: TaskNode) => canonical([task.completedAt ?? "", task.due ?? "", task.priority])
  return nodes
    .map((node) => ({ node, rank: rank(node) }))
    .sort((a, b) => (a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : a.node.task.position - b.node.task.position))
    .map(({ node }) => node)
}

function zip(shared: readonly TaskNode[], mine: readonly TaskNode[]): [TaskNode, TaskNode][] {
  const others = inOrder(mine)
  return inOrder(shared).flatMap((node, index) => {
    const other = others[index]
    return other ? [[node, other]] : []
  })
}

type Candidate = { shared: TaskNode; mine: TaskNode; score: number }

function ranks(nodes: readonly TaskNode[]): Map<TaskNode, number> {
  return new Map([...nodes].sort((a, b) => a.task.position - b.task.position).map((node, rank) => [node, rank]))
}

/** Seems gone when its list was read in full, before a copy that has the other: a hint, as its date may be stale. */
function seemsGone({ task }: TaskNode, listReadAt: number, other: TaskNode): boolean {
  return readOf(task) < listReadAt && listReadAt <= readOf(other.task)
}

/** Every possible pair, the most alike first. */
function candidatesOf(shared: readonly TaskNode[], mine: readonly TaskNode[], reads: Reads): Candidate[] {
  const others = inOrder(mine)
  const series = isSeries(shared) || isSeries(mine)
  const [rank, otherRank] = [ranks(shared), ranks(mine)]
  return inOrder(shared)
    .flatMap((node) => others.map((other) => ({ shared: node, mine: other, score: 0 })))
    .filter(({ shared: a, mine: b }) => !areOccurrences(a.task, b.task, series))
    .map((candidate) => {
      const sameRank = shared.length === mine.length && rank.get(candidate.shared) === otherRank.get(candidate.mine)
      const score = likeness(candidate.shared, candidate.mine) + placeScore(candidate.shared.task, candidate.mine.task)
      const isGone =
        seemsGone(candidate.shared, reads.shared, candidate.mine) ||
        seemsGone(candidate.mine, reads.mine, candidate.shared)
      return { ...candidate, score: score + (sameRank ? SAME_RANK : 0) + (isGone ? GONE : 0) }
    })
    .sort((a, b) => b.score - a.score)
}

class Pairing {
  readonly pairs: TaskPair[] = []
  readonly ambiguous: AmbiguousTasks[] = []
  readonly shared: Set<TaskNode>
  readonly mine: Set<TaskNode>

  constructor(
    shared: readonly TaskNode[],
    mine: readonly TaskNode[],
    readonly reads: Reads,
  ) {
    this.shared = new Set(shared)
    this.mine = new Set(mine)
  }

  pair(shared: TaskNode, mine: TaskNode): void {
    this.shared.delete(shared)
    this.mine.delete(mine)
    this.pairs.push({ shared, mine })
  }

  byKey(keyOfShared: (node: TaskNode) => string | null, keyOfMine: (node: TaskNode) => string | null): void {
    const known = keyBy(this.shared, keyOfShared)
    for (const node of [...this.mine]) {
      const match = known.get(keyOfMine(node) ?? "")?.shift()
      if (match) this.pair(match, node)
    }
  }

  pairLikely(candidates: readonly Candidate[], least: number): void {
    for (const { shared, mine, score } of candidates) {
      if (score >= least && this.shared.has(shared) && this.mine.has(mine)) this.pair(shared, mine)
    }
  }

  /** Whether the other copy, read in full in the meantime, has to hold this task as well. */
  isExpected({ task }: TaskNode, otherReadAt: number, series: boolean): boolean {
    return Number.isFinite(otherReadAt) && readOf(task) >= otherReadAt && !(series && isOccurrence(task))
  }

  /** What is left of a group: a task that the other copy has to hold is one of those, if it is clear which. */
  pairExpected(all: readonly Candidate[], series: boolean): void {
    const isExpectedInMine = ({ shared }: Candidate) => this.isExpected(shared, this.reads.mine, series)
    const isExpectedInShared = ({ mine }: Candidate) => this.isExpected(mine, this.reads.shared, series)
    for (;;) {
      let open = all.filter(({ shared, mine }) => this.shared.has(shared) && this.mine.has(mine))
      const count = (key: "shared" | "mine", candidates: readonly Candidate[]) =>
        new Set(candidates.map((candidate) => candidate[key])).size
      // As many tasks to find as there are left: the others are out of the question.
      if (count("shared", open.filter(isExpectedInMine)) >= count("mine", open)) open = open.filter(isExpectedInMine)
      if (count("mine", open.filter(isExpectedInShared)) >= count("shared", open))
        open = open.filter(isExpectedInShared)
      const best = open.find((candidate) => isExpectedInMine(candidate) || isExpectedInShared(candidate))
      if (!best) return
      const rival = open.find((other) => other !== best && (other.shared === best.shared || other.mine === best.mine))
      if (rival && best.score - rival.score < CLEAR_LEAD) return
      this.pair(best.shared, best.mine)
    }
  }

  byTitle(shared: readonly TaskNode[], mine: readonly TaskNode[]): void {
    const titleOf = ({ task }: TaskNode) => normalizedText(task.title)
    const known = keyBy(shared, titleOf)
    for (const [title, nodes] of keyBy(mine, titleOf)) this.sameTitle(known.get(title) ?? [], nodes)
  }

  sameTitle(shared: readonly TaskNode[], mine: readonly TaskNode[]): void {
    if (shared.length * mine.length > MAX_COMPARISONS) {
      for (const [node, other] of zip(shared, mine)) this.pair(node, other)
    } else this.pairLikely(candidatesOf(shared, mine, this.reads), LIKELY)
  }

  /** Tasks added together, or one that was renamed since. */
  sameCreation(shared: readonly TaskNode[], mine: readonly TaskNode[]): void {
    if (shared.length * mine.length > MAX_COMPARISONS) {
      this.byTitle(shared, mine)
      return
    }
    const candidates = candidatesOf(shared, mine, this.reads)
    const isAlone = shared.length === 1 && mine.length === 1
    this.pairLikely(candidates, isAlone ? Number.NEGATIVE_INFINITY : LIKELY)
    this.pairExpected(candidates, isSeries(shared) || isSeries(mine))
    const left = shared.filter((node) => this.shared.has(node))
    const others = mine.filter((node) => this.mine.has(node))
    for (const [node, other] of zip(left, others)) {
      this.ambiguous.push({ sharedId: node.task.id, mineId: other.task.id })
    }
  }

  byCreation(): void {
    const keyOf = ({ task }: TaskNode) => (task.source ? String(createdInSource(task) ?? UNDATED) : null)
    const known = keyBy(this.shared, keyOf)
    for (const [key, mine] of keyBy(this.mine, keyOf)) {
      const shared = known.get(key)
      if (!shared || key === UNDATED) continue
      this.sameCreation(shared, mine)
    }
  }

  /** Without a creation date on one side, only the title and the content remain. */
  undated(): void {
    const imported = (nodes: Iterable<TaskNode>) => [...nodes].filter(({ task }) => task.source !== null)
    const isUndated = ({ task }: TaskNode) => createdInSource(task) === null
    this.byTitle(imported(this.shared).filter(isUndated), imported(this.mine))
    this.byTitle(imported(this.shared), imported(this.mine).filter(isUndated))
  }

  /** The same words typed by two people in Tickleaf, or by one in Tickleaf and one in the source: two tasks, but ask. */
  suspectTwins(): void {
    const openTitle = ({ task }: TaskNode) =>
      task.deletedAt === null && task.completedAt === null ? normalizedText(task.title) : null
    const known = keyBy(this.shared, openTitle)
    for (const [title, nodes] of keyBy(this.mine, openTitle)) {
      for (const [node, other] of zip(known.get(title) ?? [], nodes)) {
        if (node.task.source !== null && other.task.source !== null) continue
        this.ambiguous.push({ sharedId: node.task.id, mineId: other.task.id })
      }
    }
  }

  result(): TaskPairing {
    const left = [...this.shared].map((shared) => ({ shared, mine: null }))
    const added = [...this.mine].map((mine) => ({ shared: null, mine }))
    return { pairs: [...this.pairs, ...left, ...added], ambiguous: this.ambiguous }
  }
}

/** Recognises the tasks that two copies of a list, or of a task for its steps, have in common. */
export function pairTasks(
  shared: readonly TaskNode[],
  mine: readonly TaskNode[],
  reads: Reads,
  sharedIdOf: (task: CopiedTask) => string,
  confirmed: ReadonlyMap<string, string>,
): TaskPairing {
  const pairing = new Pairing(shared, mine, reads)
  const idOf = ({ task }: TaskNode) => task.id
  if (confirmed.size > 0) pairing.byKey(idOf, ({ task }) => confirmed.get(task.id) ?? null)
  pairing.byKey(idOf, idOf)
  pairing.byKey(idOf, ({ task }) => (task.source === null ? sharedIdOf(task) : null))
  const sourceIdOf = ({ task }: TaskNode) => task.source?.id ?? null
  pairing.byKey(sourceIdOf, sourceIdOf)
  pairing.byCreation()
  pairing.undated()
  pairing.suspectTwins()
  return pairing.result()
}
