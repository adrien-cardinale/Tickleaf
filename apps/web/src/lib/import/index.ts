import { deviceTimeZone, nextStamp, observeUpdate } from "@/lib/services/clock"
import type { DbAccess, FetchLike } from "@/lib/sync/sync-client"
import { applyLists, deleteLists, type ListContext, type Placement } from "./apply-lists"
import { type AppliedTask, applyTasks, chunksOf, deleteTasks, type IncomingTask, type TaskContext } from "./apply-tasks"
import { confirmMissing, type Disappeared } from "./confirm-missing"
import type { FileStore } from "./file-store"
import { createGraphClient, type GetAccessToken, type GraphClient } from "./graph-client"
import { parseTimestamp } from "./graph-dates"
import type { TodoList } from "./graph-types"
import { throwIfCancelled } from "./import-error"
import { importFiles } from "./import-files"
import { accountKeyOf, type ImportIndex, loadImportIndex, type RowRef } from "./import-index"
import { createAccountReader } from "./read-account"
import type { ImportStamps } from "./reconcile"
import { createReportBuilder, type ImportReport, type ReportBuilder } from "./report"

export { createMemoryFileStore, type FileStore } from "./file-store"
export type { GetAccessToken } from "./graph-client"
export type * from "./graph-types"
export { ImportError, type ImportErrorKind } from "./import-error"
export type * from "./report"

export const GRAPH_URL = "https://graph.microsoft.com/v1.0"

const TASKS_PER_TRANSACTION = 500

export type ImportProgress =
  | { phase: "lists" | "tasks" | "details" | "saving" | "files"; done: number; total: number | null }
  | { phase: "waiting"; seconds: number }

export type ImportOptions = {
  graphUrl: string
  fetch: FetchLike
  /** Called with forceRefresh when Microsoft refuses the token it gave before. */
  getAccessToken: GetAccessToken
  access: DbAccess
  files: FileStore
  now?: Date | (() => Date)
  onProgress?: (progress: ImportProgress) => void
  signal?: AbortSignal
  /** Tells which day a due date given in UTC stands for. The zone of the device by default. */
  timeZone?: string
  /** Brings back what was deleted in Tickleaf after an earlier import. */
  restoreDeleted?: boolean
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>
}

type Reading = { client: GraphClient; lists: TodoList[]; index: ImportIndex; disappeared: Disappeared }

async function readEverything(options: ImportOptions): Promise<Reading> {
  const { onProgress, signal, access } = options
  const client = createGraphClient({
    ...options,
    onWait: (ms) => onProgress?.({ phase: "waiting", seconds: Math.ceil(ms / 1000) }),
  })
  const reader = createAccountReader({ client, onProgress })
  onProgress?.({ phase: "lists", done: 0, total: null })
  const found = await reader.readLists()
  onProgress?.({ phase: "lists", done: found.length, total: found.length })
  const lists = await Promise.all(found.map((list) => reader.readTasks(list)))
  const index = await access(loadImportIndex)
  const disappeared = await confirmMissing({ client, reader, index, lists })
  await reader.readDetails(lists)
  throwIfCancelled(signal)
  return { client, lists, index, disappeared }
}

function groupBy<Item>(items: readonly Item[], keyOf: (item: Item) => string | null): Map<string, Item[]> {
  const groups = new Map<string, Item[]>()
  for (const item of items) {
    const key = keyOf(item)
    if (key !== null) groups.set(key, [...(groups.get(key) ?? []), item])
  }
  return groups
}

/**
 * Microsoft gives a task another identifier when it changes list. The one task created at the same millisecond is taken
 * for the same task, so that what was changed in Tickleaf follows it. Gives back what has really disappeared.
 */
function followMovedTasks({ lists, index, disappeared }: Reading): RowRef[] {
  if (disappeared.tasks.length === 0) return []
  const unknown = lists.flatMap(({ tasks }) => tasks).filter((task) => !index.tasks.has(task.id))
  const byCreation = groupBy(unknown, (task) => parseTimestamp(task.createdDateTime))
  const goneByCreation = groupBy(disappeared.tasks, (ref) => ref.source.createdAt ?? null)
  return disappeared.tasks.filter((ref) => {
    const createdAt = ref.source.createdAt ?? ""
    const [task, ...others] = byCreation.get(createdAt) ?? []
    if (!task || others.length > 0 || goneByCreation.get(createdAt)?.length !== 1) return true
    index.tasks.set(task.id, ref)
    return false
  })
}

function incomingTasks(lists: readonly TodoList[], placements: readonly Placement[]): IncomingTask[] {
  const seen = new Set<string>()
  return lists.flatMap(({ list, tasks }, position) => {
    const placement = placements[position]
    if (!placement) return []
    return tasks.flatMap((task) => {
      if (seen.has(task.id)) return []
      seen.add(task.id)
      return [{ task, listId: list.id, listName: list.displayName ?? "", placement }]
    })
  })
}

/** Lets the page draw between two transactions. */
function breathe(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0))
}

type ImportContext = TaskContext & ListContext

type Saving = { access: DbAccess; reading: Reading; context: ImportContext; options: ImportOptions }

async function saveTasks({ access, reading, context, options }: Saving, placements: readonly Placement[]) {
  const { onProgress, signal } = options
  const incoming = incomingTasks(reading.lists, placements)
  const applied: AppliedTask[] = []
  let done = 0
  onProgress?.({ phase: "saving", done, total: incoming.length })
  for (const chunk of chunksOf(incoming, TASKS_PER_TRANSACTION)) {
    throwIfCancelled(signal)
    applied.push(...(await access((db) => db.transaction((tx) => applyTasks(tx, chunk, context)))))
    done += chunk.length
    onProgress?.({ phase: "saving", done, total: incoming.length })
    await breathe()
  }
  return applied
}

/** When the account has lost all its tasks at once, Microsoft closing it is likelier than the person emptying it. */
function reportEmptiedAccount(refs: readonly RowRef[], report: ReportBuilder): void {
  if (refs.length === 0) return
  const value = String(refs.length)
  report.kept.push({ list: "", title: "", taskId: null, value, fields: [], reason: "accountLooksEmpty" })
}

async function removeDisappeared({ access, reading, context }: Saving, gone: readonly RowRef[]): Promise<void> {
  const { lists, disappeared } = reading
  if (lists.every(({ tasks }) => tasks.length === 0)) {
    reportEmptiedAccount([...gone, ...disappeared.lists], context.report)
    return
  }
  if (gone.length === 0 && disappeared.lists.length === 0) return
  await access((db) =>
    db.transaction(async (tx) => {
      await deleteTasks(tx, gone, context)
      await deleteLists(tx, disappeared.lists, context)
    }),
  )
}

function readNow(now: ImportOptions["now"]): Date {
  if (now instanceof Date) return now
  return now?.() ?? new Date()
}

/**
 * Copies a whole Microsoft To Do account into Tickleaf. Importing again brings what changed at Microsoft, keeps what was
 * changed in Tickleaf, and finishes what an interrupted import has left out.
 */
export async function importMicrosoftAccount(options: ImportOptions): Promise<ImportReport> {
  const { access, files, signal, onProgress } = options
  const startedAt = readNow(options.now).toISOString()
  const reading = await readEverything(options)
  const imported = nextStamp(startedAt)
  const stamps: ImportStamps = { imported, kept: new Date(Date.parse(imported) + 1).toISOString() }
  observeUpdate(stamps.kept)
  const report = createReportBuilder()
  const context: ImportContext = {
    index: reading.index,
    stamps,
    mapping: { importedAt: imported, localZone: options.timeZone ?? deviceTimeZone() },
    accountKey: accountKeyOf(reading.lists.map(({ list }) => list)),
    restoreDeleted: options.restoreDeleted ?? false,
    report,
  }
  const saving: Saving = { access, reading, context, options }
  const gone = followMovedTasks(reading)
  const placements = await access((db) => db.transaction((tx) => applyLists(tx, reading.lists, context)))
  const applied = await saveTasks(saving, placements)
  await removeDisappeared(saving, gone)
  await importFiles(applied, {
    client: reading.client,
    access,
    files,
    stamps,
    report,
    signal,
    onProgress: (done, total) => onProgress?.({ phase: "files", done, total }),
  })
  return report.build(startedAt, readNow(options.now).toISOString())
}
