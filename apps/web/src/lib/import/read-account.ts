import { labels } from "@/lib/labels"
import { type GraphClient, type GraphPage, GraphRefusal } from "./graph-client"
import type {
  GraphAttachment,
  GraphChecklistItem,
  GraphLinkedResource,
  GraphList,
  TodoList,
  TodoTask,
} from "./graph-types"
import { ImportError } from "./import-error"

const LISTS = "/me/todo/lists"
const PAGE_SIZE = 100
const MAX_PAGES = 10_000
const EXPANSION = "$expand=checklistItems,linkedResources"

export type ReadProgress = {
  phase: "lists" | "tasks" | "details"
  done: number
  /** Null while it is not known. */
  total: number | null
}

/** A list as the person sees it come in. done: all its tasks are read. */
export type ListProgress = { id: string; name: string; tasks: number; done: boolean; shared: boolean }

export type ReadOptions = {
  client: GraphClient
  onProgress?: (progress: ReadProgress) => void
  /** Called with every list, once their names are known, then each time one of them moves on. */
  onLists?: (lists: ListProgress[]) => void
}

type Collection<Item> = { items: Item[]; complete: boolean }

type Identified = { id: string }

function isEntity(value: unknown): value is Identified {
  return typeof value === "object" && value !== null && "id" in value && typeof value.id === "string"
}

/** Delta answers also name what was removed. */
function entitiesOf<Item extends Identified>(page: GraphPage): Item[] {
  const values = Array.isArray(page.value) ? page.value : []
  return values.filter((value): value is Item => isEntity(value) && !("@removed" in value))
}

function nextLinkOf(page: GraphPage): string | null {
  const link = page["@odata.nextLink"]
  return typeof link === "string" && link !== "" ? link : null
}

export function listPath(listId: string): string {
  return `${LISTS}/${encodeURIComponent(listId)}`
}

export function taskPath(listId: string, taskId: string): string {
  return `${listPath(listId)}/tasks/${encodeURIComponent(taskId)}`
}

function withQuery(path: string, ...parts: string[]): string {
  const query = parts.filter((part) => part !== "").join("&")
  return query === "" ? path : `${path}?${query}`
}

type PageListener<Item> = (page: Item[], total: number) => void

type PageReader = {
  /** Reads what follows a first page, each entity once: the pages shift when something changes meanwhile. */
  readFrom<Item extends Identified>(first: GraphPage, onPage?: PageListener<Item>): Promise<Collection<Item>>
  readAll<Item extends Identified>(path: string, onPage?: PageListener<Item>): Promise<Collection<Item>>
}

function createPageReader(client: GraphClient): PageReader {
  const readFrom: PageReader["readFrom"] = async <Item extends Identified>(
    first: GraphPage,
    onPage?: PageListener<Item>,
  ) => {
    const items = new Map<string, Item>()
    const visited = new Set<string>()
    let page = first
    for (let count = 0; count < MAX_PAGES; count += 1) {
      const found = entitiesOf<Item>(page).filter((item) => !items.has(item.id))
      for (const item of found) items.set(item.id, item)
      onPage?.(found, items.size)
      const next = nextLinkOf(page)
      if (next === null || visited.has(next)) return { items: [...items.values()], complete: true }
      visited.add(next)
      try {
        page = (await client.getJson(next)) as GraphPage
      } catch (error) {
        if (error instanceof GraphRefusal) return { items: [...items.values()], complete: false }
        throw error
      }
    }
    return { items: [...items.values()], complete: false }
  }
  return {
    readFrom,
    readAll: async <Item extends Identified>(path: string, onPage?: PageListener<Item>) =>
      readFrom<Item>((await client.getJson(path)) as GraphPage, onPage),
  }
}

/** Gives back the refusal of Microsoft instead of throwing it. */
async function unlessRefused<Result>(read: () => Promise<Result>): Promise<Result | GraphRefusal> {
  try {
    return await read()
  } catch (error) {
    if (error instanceof GraphRefusal) return error
    throw error
  }
}

function fatalError(refusal: GraphRefusal): ImportError {
  return new ImportError(refusal.status === 403 ? "forbidden" : "server", { cause: refusal })
}

/**
 * Some accounts get only "Flagged Emails", or the lists up to some letter, from /lists; there, /lists/delta gives them
 * all. Without $top, /lists may also leave out the link to its next page. So both are read, and put together.
 */
async function readLists({ readAll }: PageReader): Promise<GraphList[]> {
  const readListed = async () => {
    const paged = await unlessRefused(() => readAll<GraphList>(withQuery(LISTS, `$top=${PAGE_SIZE}`)))
    return paged instanceof GraphRefusal ? unlessRefused(() => readAll<GraphList>(LISTS)) : paged
  }
  const [listed, changed] = await Promise.all([readListed(), unlessRefused(() => readAll<GraphList>(`${LISTS}/delta`))])
  if (listed instanceof GraphRefusal && changed instanceof GraphRefusal) throw fatalError(listed)
  const lists = new Map<string, GraphList>()
  for (const answer of [listed, changed]) {
    if (answer instanceof GraphRefusal) continue
    for (const list of answer.items) lists.set(list.id, { ...list, ...lists.get(list.id) })
  }
  return [...lists.values()].sort((a, b) => Number(isDefaultList(b)) - Number(isDefaultList(a)))
}

export function isDefaultList(list: GraphList): boolean {
  return list.wellknownListName === "defaultList"
}

type Details = {
  checklistItems: GraphChecklistItem
  linkedResources: GraphLinkedResource
  attachments: GraphAttachment
}
type DetailName = keyof Details
type MissingDetail = { listId: string; task: TodoTask; name: DetailName }

const EXPANDED = ["checklistItems", "linkedResources"] as const

/**
 * Steps and links are asked for with $expand, which nobody documents for To Do. A task without the property has none
 * only if its page leaves out the empty ones: shown for some tasks, and never as an empty array. Otherwise the property
 * stays undefined, and the task is asked for it by itself.
 */
function settleExpanded(page: readonly TodoTask[]): void {
  for (const name of EXPANDED) {
    const given = page.flatMap((task) => (Array.isArray(task[name]) ? [task[name]] : []))
    const leavesOutEmpty = given.length > 0 && given.every((items) => items.length > 0)
    for (const task of page) {
      if (Array.isArray(task[name])) continue
      if (leavesOutEmpty) task[name] = []
      else delete task[name]
    }
  }
}

function missingDetails(lists: readonly TodoList[]): MissingDetail[] {
  const missing: MissingDetail[] = []
  for (const { list, tasks } of lists) {
    for (const task of tasks) {
      if (task.hasAttachments === false) task.attachments ??= []
      for (const name of [...EXPANDED, "attachments"] as const) {
        if (!Array.isArray(task[name])) missing.push({ listId: list.id, task, name })
      }
    }
  }
  return missing
}

function setDetail({ task, name }: MissingDetail, collection: Collection<Identified>): void {
  if (collection.complete) Object.assign(task, { [name]: collection.items })
  else delete task[name]
}

export type AccountReader = {
  readLists(): Promise<GraphList[]>
  readTasks(list: GraphList): Promise<TodoList>
  /** Fills in the steps, links and files of the tasks, which it changes. */
  readDetails(lists: readonly TodoList[]): Promise<void>
}

export function nameOfList(list: GraphList): string {
  return list.displayName?.trim() ? list.displayName : labels.import.untitledList
}

export function createAccountReader({ client, onProgress, onLists }: ReadOptions): AccountReader {
  const listProgress = new Map<string, ListProgress>()
  const pages = createPageReader(client)
  let expands = true
  let tasksRead = 0

  const showList = (list: GraphList, tasks: number, done: boolean): void => {
    const { id, isShared } = list
    listProgress.set(id, { id, name: nameOfList(list), tasks, done, shared: isShared === true })
  }

  const announceLists = (): void => onLists?.([...listProgress.values()])

  const readNamedLists = async (): Promise<GraphList[]> => {
    const lists = await readLists(pages)
    for (const list of lists) showList(list, 0, false)
    announceLists()
    return lists
  }

  const readFirstPage = async (path: string): Promise<GraphPage | GraphRefusal> => {
    const plain = withQuery(path, `$top=${PAGE_SIZE}`)
    if (expands) {
      const expanded = await unlessRefused(() => client.getJson(`${plain}&${EXPANSION}`))
      if (!(expanded instanceof GraphRefusal)) return expanded as GraphPage
    }
    for (const variant of [plain, path]) {
      const page = await unlessRefused(() => client.getJson(variant))
      if (page instanceof GraphRefusal) {
        if (variant === path) return page
        continue
      }
      expands = false
      return page as GraphPage
    }
    throw new ImportError("server")
  }

  /** Pages of steps inside a task, for the tasks that have very many. */
  const followInnerPages = async (task: TodoTask): Promise<void> => {
    for (const name of EXPANDED) {
      const next = (task as Record<string, unknown>)[`${name}@odata.nextLink`]
      if (typeof next !== "string") continue
      const first = { value: task[name] ?? [], "@odata.nextLink": next }
      setDetail({ listId: "", task, name }, await pages.readFrom(first))
    }
  }

  const readTasks = async (list: GraphList): Promise<TodoList> => {
    const show = (tasks: number, done: boolean) => {
      showList(list, tasks, done)
      announceLists()
    }
    const first = await readFirstPage(`${listPath(list.id)}/tasks`)
    if (first instanceof GraphRefusal) {
      show(0, true)
      return { list, tasks: [], complete: false }
    }
    const { items, complete } = await pages.readFrom<TodoTask>(first, (page, total) => {
      settleExpanded(page)
      tasksRead += page.length
      onProgress?.({ phase: "tasks", done: tasksRead, total: null })
      show(total, false)
    })
    for (const task of items) await followInnerPages(task)
    show(items.length, true)
    return { list, tasks: items, complete }
  }

  const readDetails = async (lists: readonly TodoList[]): Promise<void> => {
    const missing = missingDetails(lists)
    const paths = missing.map(({ listId, task, name }) => `${taskPath(listId, task.id)}/${name}`)
    const report = (done: number) => onProgress?.({ phase: "details", done, total: paths.length })
    if (paths.length > 0) report(0)
    const answers = await client.getMany(paths, report)
    await Promise.all(
      missing.map(async (detail, index) => {
        const answer = answers[index]
        if (answer instanceof GraphRefusal) return
        setDetail(detail, await pages.readFrom(answer as GraphPage))
      }),
    )
  }

  return { readLists: readNamedLists, readTasks, readDetails }
}
