import type { FieldClocks, ImportSource, Project, Section, Task } from "./types"
import { DEFAULT_PRIORITY } from "./types"

type Clocked = { clocks: FieldClocks; deletedAt: string | null }

export type CopiedTask = Task & Clocked

export type CopiedSection = Section & Clocked

/** A list as one person has it: subtasks and deleted tasks included, since a deletion must win over older copies. */
export type ListCopy = {
  project: Project & { clocks?: FieldClocks }
  tasks: CopiedTask[]
  /** Without them, my sections are not carried over. */
  sections?: CopiedSection[]
}

/** The fields that a shared task has in common for everyone; reminder, focus date and place stay personal. */
export const COMMON_FIELDS = [
  "title",
  "description",
  "due",
  "dueTime",
  "recurrence",
  "priority",
  "sectionId",
  "position",
  "completedAt",
  "labels",
  "links",
  "assigneeId",
] as const

export type CommonField = (typeof COMMON_FIELDS)[number]

/** Where a value comes from. An edit made in Tickleaf always wins over a value read from the source. */
export type Stamp = { edited: boolean; at: number; revived?: true }

export type StampedRow = Pick<Task, "createdAt" | "source"> & { clocks?: FieldClocks }

/** A value that was left out because it was private: any other one is better. */
export const WITHHELD: Stamp = { edited: false, at: 0 }

export function isWithheld({ edited, at }: Stamp): boolean {
  return !edited && at === 0
}

export const READING_WINDOW = 60_000

const NO_DATE = Number.NEGATIVE_INFINITY

// The same few dates come back for every field of every task, and parsing them is what takes the longest.
const parsed = new Map<string, number>()
const MAX_PARSED = 20_000

export function parseTime(value: string): number {
  const known = parsed.get(value)
  if (known !== undefined) return known
  if (parsed.size >= MAX_PARSED) parsed.clear()
  const time = Date.parse(value)
  parsed.set(value, time)
  return time
}

export function timeOf(value: string | null | undefined): number {
  return value ? parseTime(value) : NO_DATE
}

export function isoOf(time: number): string {
  return new Date(time).toISOString()
}

/** The clock that a new value has to pass, "*" being the one of the rows older than the clocks per field. */
export function currentClock(row: StampedRow, field: string): number {
  return parseTime(row.clocks?.[field] ?? row.clocks?.["*"] ?? row.createdAt)
}

/** Values read from the source keep their clocks under this one in a merged row, and edits above. */
export function floorOf({ createdAt, source }: StampedRow): number {
  return Math.max(parseTime(createdAt), timeOf(source?.mergedSince ?? source?.importedAt))
}

export function stampOf(row: StampedRow, field: string): Stamp {
  const { source } = row
  if (source === null) return { edited: true, at: currentClock(row, field) }
  const clock = row.clocks?.[field] ?? row.clocks?.["*"]
  const importedAt = parseTime(source.importedAt)
  const settled = source.settled?.[field]
  if (clock !== undefined && settled?.clock === clock) {
    if (settled.withheld) return WITHHELD
    const revived = settled.revived ? ({ revived: true } as const) : {}
    if (!settled.editedAt) return { edited: false, at: importedAt, ...revived }
    return { edited: true, at: timeOf(settled.editedAt), ...revived }
  }
  const at = timeOf(clock)
  const isEdit = source.mergedSince ? at >= floorOf(row) + READING_WINDOW : at > importedAt
  return isEdit ? { edited: true, at } : { edited: false, at: importedAt }
}

export function compareStamps(a: Stamp, b: Stamp): number {
  return Number(a.edited) - Number(b.edited) || a.at - b.at
}

/** Whether the row still has what the source gave. */
export function isAsRead(row: StampedRow, field: string): boolean {
  const stamp = stampOf(row, field)
  return !stamp.edited && !isWithheld(stamp)
}

/** What a task says when nothing of it may be told. */
export const EMPTY_CONTENT = {
  title: "",
  description: "",
  due: null,
  dueTime: null,
  dueTimeZone: null,
  recurrence: null,
  priority: DEFAULT_PRIORITY,
  sectionId: null,
  position: 0,
  completedAt: null,
  labels: [],
  links: [],
  assigneeId: null,
}

/** An imported row with only what the source gave: what somebody wrote in Tickleaf is left out, and marked so. */
export function withoutEdits<Row extends CopiedTask>(row: Row): Row {
  const { source } = row
  const edited = COMMON_FIELDS.filter((field) => stampOf(row, field).edited)
  if (source === null || edited.length === 0) return row
  const clock = isoOf(parseTime(source.importedAt))
  const hidden: string[] = edited.includes("dueTime") ? [...edited, "dueTimeZone"] : edited
  const values = Object.fromEntries(Object.entries(EMPTY_CONTENT).filter(([field]) => hidden.includes(field)))
  const clocks = Object.fromEntries(hidden.map((field) => [field, clock]))
  const marks = Object.fromEntries(edited.map((field) => [field, { clock, withheld: true }]))
  return {
    ...row,
    ...values,
    clocks: { ...row.clocks, ...clocks },
    source: { ...source, settled: { ...source.settled, ...marks } },
  }
}

/**
 * In place of the key of its list, for a task that somebody moved into a shared list: the others only learn that it does
 * not come from there, not which of these tasks were together.
 */
export const OTHER_LIST = "other"

export function fromOtherList<Source extends ImportSource | null>(source: Source): Source {
  return source && { ...source, extra: { ...source.extra, list: OTHER_LIST } }
}

/** When each copy was last read in full, or minus infinity. */
export type Reads = { shared: number; mine: number }

/** When everything inside a list or a task was last read. */
export function fullReadOf({ source }: Pick<Task, "source">): number {
  if (source === null) return NO_DATE
  return source.fullReadAt === undefined ? parseTime(source.importedAt) : timeOf(source.fullReadAt)
}

export function readOf({ source }: Pick<Task, "source">): number {
  return timeOf(source?.importedAt)
}

export function changedInSource({ source }: Pick<Task, "source">): number | null {
  return source?.updatedAt ? parseTime(source.updatedAt) : null
}

export function createdInSource({ source }: Pick<Task, "source">): number | null {
  return source?.createdAt ? parseTime(source.createdAt) : null
}

export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join()}]`
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null"
  const entries = Object.entries(value).filter(([, item]) => item !== undefined)
  return `{${entries
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`)
    .join()}}`
}

export type TaskNode = { task: CopiedTask; children: TaskNode[] }

export function taskTree(tasks: readonly CopiedTask[]): TaskNode[] {
  const childrenOf = new Map<string | null, CopiedTask[]>()
  for (const task of tasks) {
    const siblings = childrenOf.get(task.parentId)
    if (siblings) siblings.push(task)
    else childrenOf.set(task.parentId, [task])
  }
  const nodesUnder = (parentId: string | null): TaskNode[] =>
    (childrenOf.get(parentId) ?? []).map((task) => ({ task, children: nodesUnder(task.id) }))
  return nodesUnder(null)
}

export function normalizedText(text: string): string {
  return text.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim()
}

/** 0 to 1, by pairs of consecutive letters. */
export function textSimilarity(a: string, b: string): number {
  if (a === b) return 1
  const pairs = new Map<string, number>()
  for (let index = 1; index < a.length; index += 1) {
    const pair = a.slice(index - 1, index + 1)
    pairs.set(pair, (pairs.get(pair) ?? 0) + 1)
  }
  let common = 0
  for (let index = 1; index < b.length; index += 1) {
    const pair = b.slice(index - 1, index + 1)
    const left = pairs.get(pair) ?? 0
    if (left > 0) common += 1
    pairs.set(pair, left - 1)
  }
  return a.length + b.length > 2 ? (2 * common) / (a.length + b.length - 2) : 0
}
