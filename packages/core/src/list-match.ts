import {
  type CopiedTask,
  createdInSource,
  fullReadOf,
  type ListCopy,
  normalizedText,
  readOf,
  textSimilarity,
} from "./list-copy"

export type ListMatchReason = "same-id" | "same-tasks" | "same-titles"

/** One of my lists and the shared list it is a copy of. Confidence goes from 0 to 1. */
export type ListMatch = {
  mineId: string
  sharedId: string
  confidence: number
  reason: ListMatchReason
  commonTasks: number
}

type Listed = {
  copy: ListCopy
  name: string
  readAt: number
  imported: CopiedTask[]
  bySource: Map<string, CopiedTask>
  byCreation: Map<number, CopiedTask[]>
  titles: Set<string>
}

type Comparison = { mine: Listed; shared: Listed; match: ListMatch | null; mayBeSame: boolean }

const ENOUGH = 0.5
const ENOUGH_TITLES = 3

function listed(copy: ListCopy): Listed {
  const imported = copy.tasks.filter((task) => task.parentId === null && task.source !== null)
  const byCreation = new Map<number, CopiedTask[]>()
  for (const task of imported) {
    const createdAt = createdInSource(task)
    if (createdAt === null) continue
    const twins = byCreation.get(createdAt)
    if (twins) twins.push(task)
    else byCreation.set(createdAt, [task])
  }
  return {
    copy,
    name: normalizedText(copy.project.name),
    readAt: Math.max(fullReadOf(copy.project), copy.project.source ? 0 : Math.max(0, ...imported.map(readOf))),
    imported,
    bySource: new Map(imported.map((task) => [task.source?.id ?? "", task])),
    byCreation,
    titles: new Set(imported.map((task) => normalizedText(task.title))),
  }
}

function looksLike(task: CopiedTask, other: CopiedTask): boolean {
  return textSimilarity(normalizedText(task.title), normalizedText(other.title)) >= ENOUGH
}

function isIn(task: CopiedTask, list: Listed): boolean {
  if (list.bySource.has(task.source?.id ?? "")) return true
  const twins = list.byCreation.get(createdInSource(task) ?? Number.NaN)
  if (!twins) return false
  // One task created at that instant on each side: renamed or not, it is the same.
  return twins.length === 1 || twins.some((twin) => looksLike(task, twin))
}

function isAlive(task: CopiedTask): boolean {
  return task.deletedAt === null
}

/** Tasks of the later copy that already existed at the earlier reading, and should have been in it. */
function unexplained(earlier: Listed, later: Listed): number {
  return later.imported.filter((task) => {
    const createdAt = createdInSource(task)
    return isAlive(task) && createdAt !== null && createdAt < earlier.readAt && !isIn(task, earlier)
  }).length
}

/** Tasks gone from the later copy: deleted since, or never there. */
function gone(earlier: Listed, later: Listed): number {
  return earlier.imported.filter((task) => isAlive(task) && !isIn(task, later)).length
}

function hasDates({ imported }: Listed): boolean {
  return imported.some((task) => createdInSource(task) !== null)
}

function byTitles(mine: Listed, shared: Listed): Comparison {
  const common = [...mine.titles].filter((title) => shared.titles.has(title)).length
  const share = common / Math.max(1, Math.min(mine.titles.size, shared.titles.size))
  const sameName = mine.name === shared.name
  const isSame = common >= ENOUGH_TITLES && share >= (sameName ? 0.6 : 0.85)
  return {
    mine,
    shared,
    match: isSame ? matchOf(mine, shared, share * (sameName ? 0.8 : 0.6), "same-titles", common) : null,
    mayBeSame: sameName || share >= ENOUGH,
  }
}

function matchOf(
  { copy: mine }: Listed,
  { copy: shared }: Listed,
  confidence: number,
  reason: ListMatchReason,
  commonTasks: number,
): ListMatch {
  return { mineId: mine.project.id, sharedId: shared.project.id, confidence, reason, commonTasks }
}

function compare(mine: Listed, shared: Listed): Comparison {
  const common = mine.imported.filter((task) => isIn(task, shared)).length
  const sourceId = mine.copy.project.source?.id
  if (sourceId !== undefined && sourceId === shared.copy.project.source?.id) {
    return { mine, shared, match: matchOf(mine, shared, 1, "same-id", common), mayBeSame: true }
  }
  const comparable = hasDates(mine) && hasDates(shared)
  if (!comparable && mine.imported.length > 0 && shared.imported.length > 0 && common === 0)
    return byTitles(mine, shared)
  const [earlier, later] = mine.readAt < shared.readAt ? [mine, shared] : [shared, mine]
  const against = unexplained(earlier, later)
  const missing = gone(earlier, later)
  const explained = common / Math.max(1, common + against)
  const kept = common / Math.max(1, common + against + 0.25 * missing)
  const sameName = mine.name === shared.name
  const confidence = Math.min(0.99, sameName ? explained : kept)
  return {
    mine,
    shared,
    match: isSameList({ common, against, missing, sameName })
      ? matchOf(mine, shared, confidence, "same-tasks", common)
      : null,
    mayBeSame: against === 0 ? sameName || common > 0 : explained >= 0.25,
  }
}

type Evidence = { common: number; against: number; missing: number; sameName: boolean }

function isSameList({ common, against, missing, sameName }: Evidence): boolean {
  // A single task in common may just have been moved from one list to the other.
  if (common === 1) return sameName ? against === 0 && missing <= 1 : against + missing === 0
  const doubt = sameName ? against : against + 0.25 * missing
  return common > 0 && common / (common + doubt) >= (sameName ? ENOUGH : ENOUGH + 0.1)
}

function isImported({ copy, imported }: Listed): boolean {
  return copy.project.source !== null || imported.length > 0
}

function comparisons(mine: readonly ListCopy[], shared: readonly ListCopy[]): Comparison[] {
  const others = shared.map(listed).filter(isImported)
  return mine
    .map(listed)
    .filter(isImported)
    .flatMap((list) => others.map((other) => compare(list, other)))
}

function byStrength(a: ListMatch, b: ListMatch): number {
  const certain = Number(b.reason === "same-id") - Number(a.reason === "same-id")
  return certain || b.commonTasks - a.commonTasks || b.confidence - a.confidence || (a.sharedId < b.sharedId ? -1 : 1)
}

function strongest(candidates: readonly ListMatch[]): ListMatch[] {
  const taken = new Set<string>()
  return [...candidates].sort(byStrength).filter(({ mineId, sharedId }) => {
    if (taken.has(`mine/${mineId}`) || taken.has(`shared/${sharedId}`)) return false
    taken.add(`mine/${mineId}`).add(`shared/${sharedId}`)
    return true
  })
}

/** Which of my lists are copies of lists that someone already shares. A name alone is never enough. */
export function matchLists(mine: ListCopy[], shared: ListCopy[]): ListMatch[] {
  return strongest(comparisons(mine, shared).flatMap(({ match }) => match ?? []))
}

/** Lists that nothing tells apart nor brings together, to ask about: two empty "Groceries", for instance. */
export function doubtfulLists(mine: ListCopy[], shared: ListCopy[]): { mineId: string; sharedId: string }[] {
  const compared = comparisons(mine, shared)
  const matches = strongest(compared.flatMap(({ match }) => match ?? []))
  const matched = new Set(matches.flatMap(({ mineId, sharedId }) => [`mine/${mineId}`, `shared/${sharedId}`]))
  return compared
    .filter(({ mayBeSame }) => mayBeSame)
    .map(({ mine: list, shared: other }) => ({ mineId: list.copy.project.id, sharedId: other.copy.project.id }))
    .filter(({ mineId, sharedId }) => !matched.has(`mine/${mineId}`) && !matched.has(`shared/${sharedId}`))
}
