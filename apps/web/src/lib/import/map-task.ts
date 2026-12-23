import {
  DEFAULT_PRIORITY,
  type ImportSource,
  type IsoDate,
  type Priority,
  type Recurrence,
  type TaskLink,
} from "@tickleaf/core"
import { describeDateTime, parseTimestamp, readDay, readInstant } from "./graph-dates"
import type { GraphChecklistItem, GraphLinkedResource, GraphTask, TodoTask } from "./graph-types"
import { htmlToText, type NoteText } from "./html-text"
import { readRecurrence } from "./map-recurrence"
import type { FieldOutcome, MappedField, ReportReason } from "./report"
import { sourceKey } from "./source-ids"

export type MappedTask = {
  title: string
  description: string
  due: IsoDate | null
  reminderAt: string | null
  recurrence: Recurrence | null
  priority: Priority
  completedAt: string | null
  labels: string[]
  links: TaskLink[]
  createdAt: string
  source: ImportSource
}

export type MappedStep = Pick<MappedTask, "title" | "completedAt" | "createdAt" | "source">

export type Mapped<Values> = { values: Values; fields: MappedField[] }

export type MappingContext = {
  importedAt: string
  /** Zone of the device, which tells midnight in due dates given in UTC. */
  localZone: string
}

const HIGH_PRIORITY: Priority = 1
const UNSAFE_ADDRESS = /^(?:javascript|data|vbscript|file|blob):/i
// biome-ignore lint/suspicious/noControlCharactersInRegex: browsers ignore them in an address, so they could hide its scheme
const IGNORED_IN_ADDRESS = /[\u0000-\u0020]/g
const MAX_KEPT_VALUE = 2000

const HANDLED_FIELDS: ReadonlySet<string> = new Set<keyof TodoTask>([
  "id",
  "title",
  "body",
  "bodyLastModifiedDateTime",
  "categories",
  "completedDateTime",
  "createdDateTime",
  "dueDateTime",
  "hasAttachments",
  "importance",
  "isReminderOn",
  "lastModifiedDateTime",
  "recurrence",
  "reminderDateTime",
  "startDateTime",
  "status",
  "checklistItems",
  "linkedResources",
  "attachments",
])

/** Collects what becomes of each source field, and the values that Tickleaf keeps without showing them. */
class Ledger {
  readonly fields: MappedField[] = []
  readonly extra: Record<string, string> = {}

  moved(field: string): void {
    this.fields.push({ field, outcome: "moved" })
  }

  noted(field: string, outcome: FieldOutcome, reason: ReportReason, value?: string): void {
    this.fields.push({ field, outcome, reason, ...(value === undefined ? {} : { value }) })
  }

  keep(field: string, value: string): void {
    this.extra[field] = value.slice(0, MAX_KEPT_VALUE)
  }
}

function describeLostNote(lost: NoteText["lost"]): ReportReason | null {
  if (lost.images > 0) return "noteImages"
  return lost.formatting || lost.table ? "noteFormatting" : null
}

function mapNote({ body }: GraphTask, ledger: Ledger): string {
  const content = body?.content ?? ""
  if (content === "") return ""
  if (body?.contentType?.toLowerCase() !== "html") {
    ledger.moved("body")
    return content.replace(/\r\n?/g, "\n")
  }
  const { text, lost } = htmlToText(content)
  const reason = describeLostNote(lost)
  if (reason === null) ledger.moved("body")
  else ledger.noted("body", reason === "noteImages" ? "lost" : "converted", reason)
  return text
}

function mapDue({ dueDateTime }: GraphTask, localZone: string, ledger: Ledger): IsoDate | null {
  if (!dueDateTime?.dateTime) return null
  const raw = describeDateTime(dueDateTime)
  const day = readDay(dueDateTime, localZone)
  if (day !== null && !day.guessed) {
    ledger.moved("dueDateTime")
    return day.date
  }
  ledger.keep("dueDateTime", raw)
  if (day === null) ledger.noted("dueDateTime", "lost", "dueDateUnreadable", raw)
  else ledger.noted("dueDateTime", "converted", "dueDateGuessed", raw)
  return day?.date ?? null
}

function mapReminder({ isReminderOn, reminderDateTime }: GraphTask, ledger: Ledger): string | null {
  if (isReminderOn !== null && isReminderOn !== undefined) ledger.moved("isReminderOn")
  if (!reminderDateTime?.dateTime) return null
  const raw = describeDateTime(reminderDateTime)
  const read = readInstant(reminderDateTime)
  if (isReminderOn === true && read?.knownZone) {
    ledger.moved("reminderDateTime")
    return read.instant.toISOString()
  }
  ledger.keep("reminderDateTime", raw)
  if (isReminderOn !== true) {
    ledger.noted("reminderDateTime", "lost", "reminderOff", raw)
    return null
  }
  if (read === null) ledger.noted("reminderDateTime", "lost", "reminderUnreadable", raw)
  else ledger.noted("reminderDateTime", "converted", "unknownTimeZone", raw)
  return read?.instant.toISOString() ?? null
}

function mapRecurrence({ recurrence: source }: GraphTask, due: IsoDate | null, ledger: Ledger): Recurrence | null {
  if (!source?.pattern) return null
  const { recurrence, approximation } = readRecurrence(source, due)
  if (approximation === null) {
    ledger.moved("recurrence")
    return recurrence
  }
  const raw = JSON.stringify(source)
  ledger.keep("recurrence", raw)
  if (recurrence === null) ledger.noted("recurrence", "lost", "repeatUnreadable", raw)
  else ledger.noted("recurrence", "converted", "repeatOtherMonth", raw)
  return recurrence
}

function mapImportance({ importance }: GraphTask, ledger: Ledger): Priority {
  if (!importance) return DEFAULT_PRIORITY
  if (importance === "low") {
    ledger.keep("importance", importance)
    ledger.noted("importance", "converted", "lowImportance")
  } else ledger.moved("importance")
  return importance === "high" ? HIGH_PRIORITY : DEFAULT_PRIORITY
}

function mapStatus(task: GraphTask, importedAt: string, ledger: Ledger): string | null {
  const { status, completedDateTime } = task
  const completed = readInstant(completedDateTime)
  if (status !== "completed") {
    if (status === "notStarted") ledger.moved("status")
    else if (status) {
      ledger.keep("status", status)
      ledger.noted("status", "lost", "otherStatus", status)
    }
    if (completedDateTime?.dateTime) {
      const raw = describeDateTime(completedDateTime)
      ledger.keep("completedDateTime", raw)
      ledger.noted("completedDateTime", "lost", "completionDateUnused", raw)
    }
    return null
  }
  if (completed !== null) {
    ledger.moved("status")
    ledger.moved("completedDateTime")
    return completed.instant.toISOString()
  }
  ledger.noted("status", "converted", "completionDateMissing")
  return parseTimestamp(task.lastModifiedDateTime) ?? importedAt
}

function mapStart({ startDateTime }: GraphTask, ledger: Ledger): void {
  if (!startDateTime?.dateTime) return
  const raw = describeDateTime(startDateTime)
  ledger.keep("startDateTime", raw)
  ledger.noted("startDateTime", "lost", "startDate", raw)
}

function mapCategories({ categories }: GraphTask, ledger: Ledger): string[] {
  const names = [...new Set(categories ?? [])].filter((name) => name !== "")
  if (names.length > 0) ledger.moved("categories")
  return names
}

function isUnsafeAddress(url: string): boolean {
  return UNSAFE_ADDRESS.test(url.replace(IGNORED_IN_ADDRESS, ""))
}

export function mapLink(resource: GraphLinkedResource): Mapped<TaskLink> {
  const ledger = new Ledger()
  const address = resource.webUrl?.trim() ?? ""
  const isUnsafe = isUnsafeAddress(address)
  if (isUnsafe) ledger.noted("webUrl", "lost", "linkUnsafe", address)
  else if (address === "") ledger.noted("webUrl", "converted", "linkWithoutAddress", resource.displayName ?? "")
  else ledger.moved("webUrl")
  if (resource.displayName) ledger.moved("displayName")
  if (resource.applicationName) ledger.moved("applicationName")
  if (resource.externalId) ledger.noted("externalId", "lost", "linkExternalId", resource.externalId)
  const values = {
    url: isUnsafe ? "" : address,
    title: resource.displayName ?? "",
    app: resource.applicationName ?? "",
  }
  return { values, fields: ledger.fields }
}

function keepLinkDetails(resources: readonly GraphLinkedResource[], ledger: Ledger): void {
  const externalIds = resources.flatMap(({ externalId }) => externalId || [])
  const unsafe = resources.flatMap(({ webUrl }) => (webUrl && isUnsafeAddress(webUrl) ? webUrl : []))
  if (externalIds.length > 0) ledger.keep("linkedResources.externalId", JSON.stringify(externalIds))
  if (unsafe.length > 0) ledger.keep("linkedResources.webUrl", JSON.stringify(unsafe))
}

/** Properties that Microsoft has added since, or that this app does not know. */
function keepUnknownFields(task: TodoTask, ledger: Ledger): void {
  for (const [field, value] of Object.entries(task)) {
    if (HANDLED_FIELDS.has(field) || field.includes("@odata.") || value === null || value === undefined) continue
    const text = typeof value === "string" ? value : JSON.stringify(value)
    ledger.keep(field, text)
    ledger.noted(field, "lost", "unknownField", text.slice(0, 200))
  }
}

function sourceOf(graphId: string, context: MappingContext, created?: string | null, updated?: string | null) {
  const createdAt = parseTimestamp(created)
  const updatedAt = parseTimestamp(updated)
  const source: ImportSource = { provider: "microsoft-todo", id: graphId, importedAt: context.importedAt }
  if (createdAt !== null) source.createdAt = createdAt
  if (updatedAt !== null) source.updatedAt = updatedAt
  return source
}

export function mapTask(task: TodoTask, listId: string, context: MappingContext): Mapped<MappedTask> {
  const ledger = new Ledger()
  const source = sourceOf(task.id, context, task.createdDateTime, task.lastModifiedDateTime)
  ledger.moved("title")
  if (source.createdAt) ledger.moved("createdDateTime")
  if (source.updatedAt) ledger.moved("lastModifiedDateTime")
  if (parseTimestamp(task.bodyLastModifiedDateTime)) {
    ledger.noted("bodyLastModifiedDateTime", "lost", "technicalDate")
  }
  const due = mapDue(task, context.localZone, ledger)
  const values = {
    title: task.title ?? "",
    description: mapNote(task, ledger),
    due,
    reminderAt: mapReminder(task, ledger),
    recurrence: mapRecurrence(task, due, ledger),
    priority: mapImportance(task, ledger),
    completedAt: mapStatus(task, context.importedAt, ledger),
    labels: mapCategories(task, ledger),
    links: (task.linkedResources ?? []).map((resource) => mapLink(resource).values),
    createdAt: source.createdAt ?? context.importedAt,
  }
  mapStart(task, ledger)
  keepLinkDetails(task.linkedResources ?? [], ledger)
  keepUnknownFields(task, ledger)
  source.extra = { ...ledger.extra, list: sourceKey(listId) }
  if (task.checklistItems === undefined) source.fullReadAt = null
  return { values: { ...values, source }, fields: ledger.fields }
}

export function mapStep(item: GraphChecklistItem, task: GraphTask, context: MappingContext): Mapped<MappedStep> {
  const ledger = new Ledger()
  const source = sourceOf(item.id, context, item.createdDateTime)
  source.extra = { task: sourceKey(task.id) }
  ledger.moved("displayName")
  if (source.createdAt) ledger.moved("createdDateTime")
  const checkedAt = parseTimestamp(item.checkedDateTime)
  let completedAt: string | null = null
  if (item.isChecked) {
    completedAt = checkedAt ?? parseTimestamp(task.lastModifiedDateTime) ?? context.importedAt
    if (checkedAt === null) ledger.noted("isChecked", "converted", "stepCompletionDateMissing")
    else ledger.moved("checkedDateTime")
  }
  if (item.isChecked === false || checkedAt !== null) ledger.moved("isChecked")
  const createdAt = source.createdAt ?? parseTimestamp(task.createdDateTime) ?? context.importedAt
  return { values: { title: item.displayName ?? "", completedAt, createdAt, source }, fields: ledger.fields }
}
