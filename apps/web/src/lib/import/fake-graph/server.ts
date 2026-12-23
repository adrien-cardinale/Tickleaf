import type { FetchLike } from "@/lib/sync/sync-client"
import type { GetAccessToken } from "../graph-client"
import type { GraphAttachment, GraphChecklistItem, GraphLinkedResource, GraphList, GraphTask } from "../graph-types"

export type FakeTask = GraphTask & {
  checklistItems: GraphChecklistItem[]
  linkedResources: GraphLinkedResource[]
  /** With contentBytes, which the list of files leaves out as Microsoft does. */
  attachments: GraphAttachment[]
}

export type FakeList = { list: GraphList; tasks: FakeTask[] }

export type FakeAccount = { id: string; lists: FakeList[] }

export type FakeBehavior = {
  /** Size of a page without $top, and the largest that $top gives. */
  defaultPageSize: number
  maxPageSize: number
  /** What /lists hides, as reported by several people; /lists/delta always gives everything. */
  hiddenLists: "none" | "allButFlagged" | "afterFirstPage"
  /** How $expand is treated. */
  expansion: "full" | "withoutEmpty" | "ignored" | "refused"
  files: "both" | "valueOnly" | "jsonOnly"
  supportsBatch: boolean
  /** Every nth request is refused: 429 with Retry-After, or a lost connection. 0 for never. */
  throttleEvery: number
  retryAfterSeconds: number
  disconnectEvery: number
  /** Requests that a token is good for. */
  tokenRequests: number
  latencyMs: number
}

export type FakeGraph = {
  url: string
  fetch: FetchLike
  accounts: Map<string, FakeAccount>
  behavior: FakeBehavior
  /** Method and path of each request, those inside batches included. */
  requests: string[]
  readonly maxConcurrent: number
  tokensFor(accountId: string): GetAccessToken
}

const HOST = "https://graph.fake"
const VERSION = "/v1.0"
const MAX_BATCH_SIZE = 20
const MAX_CONCURRENT = 4

const USUAL_BEHAVIOR: FakeBehavior = {
  defaultPageSize: 10,
  maxPageSize: 100,
  hiddenLists: "none",
  expansion: "full",
  files: "both",
  supportsBatch: true,
  throttleEvery: 0,
  retryAfterSeconds: 1,
  disconnectEvery: 0,
  tokenRequests: Number.POSITIVE_INFINITY,
  latencyMs: 0,
}

type Answer = {
  status: number
  body?: unknown
  bytes?: Uint8Array
  contentType?: string
  headers?: Record<string, string>
}

function refusal(status: number, code: string, headers?: Record<string, string>): Answer {
  return { status, body: { error: { code, message: code } }, headers }
}

const NOT_FOUND = refusal(404, "ErrorItemNotFound")

function toResponse({ status, body, bytes, contentType, headers }: Answer): Response {
  if (bytes) return new Response(bytes.slice(), { status, headers: { "Content-Type": contentType ?? "", ...headers } })
  return Response.json(body ?? {}, { status, headers })
}

function decodeBase64(text: string): Uint8Array {
  return Uint8Array.from(atob(text), (character) => character.charCodeAt(0))
}

export function encodeBase64(bytes: Uint8Array): string {
  return btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""))
}

/** In-memory stand-in for the To Do part of Microsoft Graph, for tests and the demo. It never uses the network. */
export function createFakeGraph(accounts: readonly FakeAccount[], behavior: Partial<FakeBehavior> = {}): FakeGraph {
  const settings: FakeBehavior = { ...USUAL_BEHAVIOR, ...behavior }
  const byId = new Map(accounts.map((account) => [account.id, account]))
  const tokens = new Map<string, { accountId: string; uses: number }>()
  const requests: string[] = []
  let received = 0
  let running = 0
  let maxConcurrent = 0

  const page = <Item extends object>(
    items: readonly Item[],
    url: URL,
    { render = (item: Item): object => item, mayContinue = true } = {},
  ): Answer => {
    const asked = Number(url.searchParams.get("$top") ?? settings.defaultPageSize)
    const size = Math.max(1, Math.min(asked, settings.maxPageSize))
    const start = Number(url.searchParams.get("$skiptoken") ?? 0)
    const body: Record<string, unknown> = { value: items.slice(start, start + size).map(render) }
    if (mayContinue && start + size < items.length) {
      const next = new URL(url)
      next.searchParams.set("$skiptoken", String(start + size))
      body["@odata.nextLink"] = next.toString()
    }
    return { status: 200, body }
  }

  const listsAnswer = ({ lists }: FakeAccount, url: URL): Answer => {
    const isListed = ({ wellknownListName }: GraphList) =>
      settings.hiddenLists !== "allButFlagged" || wellknownListName === "flaggedEmails"
    const listed = lists.map(({ list }) => ({ "@odata.etag": `W/"${list.id}"`, ...list })).filter(isListed)
    return page(listed, url, { mayContinue: settings.hiddenLists !== "afterFirstPage" })
  }

  const deltaAnswer = ({ lists }: FakeAccount, url: URL): Answer => {
    const answer = page(lists, url, { render: ({ list }) => list })
    const body = answer.body as Record<string, unknown>
    if (body["@odata.nextLink"] === undefined) body["@odata.deltaLink"] = `${url.origin}${url.pathname}?$deltatoken=1`
    return answer
  }

  const taskBody = (task: FakeTask, url: URL): object => {
    const { checklistItems, linkedResources, attachments, ...fields } = task
    const base = {
      "@odata.etag": `W/"${task.lastModifiedDateTime}"`,
      hasAttachments: attachments.length > 0,
      ...fields,
    }
    const expanded = (url.searchParams.get("$expand") ?? "").split(",")
    const details = Object.entries({ checklistItems, linkedResources }).filter(([name, items]) => {
      if (settings.expansion === "ignored" || !expanded.includes(name)) return false
      return settings.expansion === "full" || items.length > 0
    })
    return { ...base, ...Object.fromEntries(details) }
  }

  const fileAnswer = (file: GraphAttachment, wantsBytes: boolean): Answer => {
    const isServed = settings.files === "both" || (settings.files === "valueOnly") === wantsBytes
    if (!isServed) return NOT_FOUND
    if (!wantsBytes) return { status: 200, body: { "@odata.type": "#microsoft.graph.taskFileAttachment", ...file } }
    return { status: 200, bytes: decodeBase64(file.contentBytes ?? ""), contentType: file.contentType ?? "" }
  }

  const taskAnswer = (task: FakeTask, rest: readonly string[], url: URL): Answer => {
    const [name, id, value] = rest
    if (name === undefined) return { status: 200, body: taskBody(task, url) }
    if (name === "checklistItems" || name === "linkedResources") return page(task[name], url)
    if (name !== "attachments") return NOT_FOUND
    if (id === undefined) return page(task.attachments, url, { render: ({ contentBytes: _, ...file }) => file })
    const file = task.attachments.find((attachment) => attachment.id === id)
    return file ? fileAnswer(file, value === "$value") : NOT_FOUND
  }

  const route = (account: FakeAccount, url: URL): Answer => {
    const path = url.pathname
      .slice(VERSION.length + 1)
      .split("/")
      .map(decodeURIComponent)
    const [me, todo, collection, listId, name, taskId, ...rest] = path
    if (me !== "me" || todo !== "todo" || collection !== "lists") return NOT_FOUND
    if (listId === undefined) return listsAnswer(account, url)
    if (listId === "delta") return deltaAnswer(account, url)
    const entry = account.lists.find(({ list }) => list.id === listId)
    if (!entry) return NOT_FOUND
    if (name === undefined) return { status: 200, body: entry.list }
    if (name !== "tasks") return NOT_FOUND
    const isRefused = url.searchParams.has("$expand") && settings.expansion === "refused"
    if (isRefused) return refusal(400, "RequestBroker--ParseUri")
    if (taskId === undefined) return page(entry.tasks, url, { render: (task) => taskBody(task, url) })
    const task = entry.tasks.find(({ id }) => id === taskId)
    return task ? taskAnswer(task, rest, url) : NOT_FOUND
  }

  const answer = (url: URL, authorization: string | null): Answer => {
    received += 1
    requests.push(`GET ${url.pathname}${url.search}`)
    const token = tokens.get(authorization?.replace(/^Bearer /, "") ?? "")
    const account = byId.get(token?.accountId ?? "")
    if (!token || !account || token.uses >= settings.tokenRequests) return refusal(401, "InvalidAuthenticationToken")
    token.uses += 1
    if (settings.throttleEvery > 0 && received % settings.throttleEvery === 0) {
      return refusal(429, "TooManyRequests", { "Retry-After": String(settings.retryAfterSeconds) })
    }
    return route(account, url)
  }

  const batchAnswer = (text: string, authorization: string | null): Answer => {
    const { requests: parts } = JSON.parse(text) as { requests: { id: string; url: string }[] }
    if (!settings.supportsBatch) return NOT_FOUND
    if (parts.length > MAX_BATCH_SIZE) return refusal(400, "BadRequest")
    const responses = parts.map(({ id, url }) => {
      const { status, headers, body } = answer(new URL(`${HOST}${VERSION}${url}`), authorization)
      return { id, status, headers: headers ?? {}, body: body ?? {} }
    })
    return { status: 200, body: { responses } }
  }

  const respond = async (input: string, init: RequestInit): Promise<Response> => {
    const url = new URL(input)
    const isBatch = url.pathname === `${VERSION}/$batch`
    if (settings.latencyMs > 0) await new Promise((resolve) => setTimeout(resolve, settings.latencyMs))
    else await Promise.resolve()
    init.signal?.throwIfAborted()
    if (settings.disconnectEvery > 0 && (received + 1) % settings.disconnectEvery === 0) {
      received += 1
      throw new TypeError("Failed to fetch")
    }
    const authorization = new Headers(init.headers).get("Authorization")
    if (url.origin !== HOST) throw new TypeError(`Unexpected host ${url.origin}`)
    return toResponse(isBatch ? batchAnswer(String(init.body), authorization) : answer(url, authorization))
  }

  return {
    url: `${HOST}${VERSION}`,
    accounts: byId,
    behavior: settings,
    requests,
    get maxConcurrent() {
      return maxConcurrent
    },
    fetch: async (input, init) => {
      const cost = input.endsWith("/$batch") ? MAX_CONCURRENT : 1
      running += cost
      maxConcurrent = Math.max(maxConcurrent, running)
      try {
        return await respond(input, init)
      } finally {
        running -= cost
      }
    },
    tokensFor: (accountId) => async () => {
      const token = `fake-${tokens.size + 1}`
      tokens.set(token, { accountId, uses: 0 })
      return token
    },
  }
}
