import { type AttachmentRow, attachments, type Db } from "@tickleaf/db"
import { inArray } from "@tickleaf/db/orm"
import { type AttachmentToAdd, addAttachments, type FileStore, isFileError, removeAttachment } from "@/lib/files"
import { labels } from "@/lib/labels"
import type { DbAccess } from "@/lib/sync/sync-client"
import { type AppliedTask, chunksOf } from "./apply-tasks"
import { type GraphClient, GraphRefusal } from "./graph-client"
import { parseTimestamp } from "./graph-dates"
import type { GraphAttachment } from "./graph-types"
import { throwIfCancelled } from "./import-error"
import { taskPath } from "./read-account"
import type { MappedField, ReportBuilder, ReportItem } from "./report"
import { isImportedId, rowIdFor } from "./source-ids"

const LOOKUP_SIZE = 1000
/** Files saved together. They are all in memory at once, hence the limit on their size. */
const BATCH_FILES = 50
const BATCH_BYTES = 32 * 1024 * 1024
/** Once the storage has refused this many files, asking Microsoft for more is pointless. */
const MAX_STORAGE_FAILURES = 3

export type FileContext = {
  client: GraphClient
  access: DbAccess
  files: FileStore
  restoreDeleted: boolean
  report: ReportBuilder
  signal?: AbortSignal
  onProgress?: (done: number, total: number) => void
}

type FoundFile = { id: string; attachment: GraphAttachment; applied: AppliedTask }

type FilePlan = { known: FoundFile[]; missing: FoundFile[]; removedIds: string[] }

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null
}

/** The documentation shows the attachment inside a "value" property, and others get it bare. */
function contentOf(answer: unknown): string | null {
  const attachment = isObject(answer) && isObject(answer.value) ? answer.value : answer
  return isObject(attachment) && typeof attachment.contentBytes === "string" ? attachment.contentBytes : null
}

function fromBase64(text: string): Uint8Array | null {
  try {
    const decoded = atob(text.replace(/\s/g, "").replace(/-/g, "+").replace(/_/g, "/"))
    const bytes = new Uint8Array(decoded.length)
    for (let index = 0; index < decoded.length; index += 1) bytes[index] = decoded.charCodeAt(index)
    return bytes
  } catch {
    return null
  }
}

async function download(client: GraphClient, { attachment, applied }: FoundFile): Promise<Uint8Array | null> {
  if (typeof attachment.contentBytes === "string") return fromBase64(attachment.contentBytes)
  const { task, listId } = applied.incoming
  const path = `${taskPath(listId, task.id)}/attachments/${encodeURIComponent(attachment.id)}`
  try {
    const bytes = await client.getBytes(`${path}/$value`)
    if (bytes.length > 0 || !attachment.size) return bytes
  } catch (error) {
    if (!(error instanceof GraphRefusal)) throw error
  }
  try {
    const content = contentOf(await client.getJson(path))
    return content === null ? null : fromBase64(content)
  } catch (error) {
    if (error instanceof GraphRefusal) return null
    throw error
  }
}

function describe(attachment: GraphAttachment): MappedField[] {
  const fields = ["contentBytes", "name", "contentType", "size"] as const
  const moved: MappedField[] = fields
    .filter((field) => field === "contentBytes" || (attachment[field] !== null && attachment[field] !== undefined))
    .map((field) => ({ field, outcome: "moved" }))
  if (parseTimestamp(attachment.lastModifiedDateTime)) moved.push({ field: "lastModifiedDateTime", outcome: "moved" })
  return moved
}

function itemOf({ applied }: FoundFile): Omit<ReportItem, "value"> {
  const { task, listName } = applied.incoming
  return { list: listName, title: task.title ?? "", taskId: applied.rowId }
}

async function readRows(access: DbAccess, taskIds: readonly string[]): Promise<Map<string, AttachmentRow[]>> {
  const rows = await access(async (db: Db) => {
    const found: AttachmentRow[] = []
    for (const chunk of chunksOf(taskIds, LOOKUP_SIZE)) {
      found.push(...(await db.select().from(attachments).where(inArray(attachments.taskId, chunk))))
    }
    return found
  })
  const byTask = new Map<string, AttachmentRow[]>()
  for (const row of rows) byTask.set(row.taskId, [...(byTask.get(row.taskId) ?? []), row])
  return byTask
}

/** The same file under another identifier: its task has changed list, or its list is now shared. */
function isSameFile(row: AttachmentRow, { name, lastModifiedDateTime }: GraphAttachment): boolean {
  return row.name === (name?.trim() || labels.files.unnamed) && row.createdAt === parseTimestamp(lastModifiedDateTime)
}

/** Sorts the files of a task: already here, to be copied, and those that Microsoft no longer has. */
async function planTask(
  applied: AppliedTask,
  rows: readonly AttachmentRow[],
  { files, restoreDeleted }: FileContext,
): Promise<FilePlan> {
  const plan: FilePlan = { known: [], missing: [], removedIds: [] }
  const unmatched = new Map(rows.map((row) => [row.id, row]))
  const { task } = applied.incoming
  const found = (task.attachments ?? []).map((attachment) => {
    const file: FoundFile = { id: rowIdFor("file", applied.spaceId, task.id, attachment.id), attachment, applied }
    const row = unmatched.get(file.id)
    unmatched.delete(file.id)
    return { file, row }
  })
  for (const { file, row: sameId } of found) {
    const row = sameId ?? [...unmatched.values()].find((candidate) => isSameFile(candidate, file.attachment))
    if (row) unmatched.delete(row.id)
    const isErased = row !== undefined && applied.revived && !(await files.has(row.sha256))
    // One that was deleted in Tickleaf stays deleted.
    const isKnown = row !== undefined && !isErased && (row.deletedAt === null || !restoreDeleted)
    if (isKnown) plan.known.push(file)
    else plan.missing.push(row ? { ...file, id: row.id } : file)
  }
  for (const { id, deletedAt } of unmatched.values()) {
    if (deletedAt === null && isImportedId(id)) plan.removedIds.push(id)
  }
  return plan
}

function batchesOf(found: readonly FoundFile[]): FoundFile[][] {
  const batches: FoundFile[][] = []
  let bytes = 0
  for (const file of found) {
    const size = file.attachment.size ?? 0
    const last = batches.at(-1)
    if (last && last.length < BATCH_FILES && bytes + size <= BATCH_BYTES) {
      last.push(file)
      bytes += size
    } else {
      batches.push([file])
      bytes = size
    }
  }
  return batches
}

function additionOf({ id, attachment, applied }: FoundFile, bytes: Uint8Array): AttachmentToAdd {
  return {
    id,
    taskId: applied.rowId,
    name: attachment.name ?? "",
    contentType: attachment.contentType ?? "",
    createdAt: parseTimestamp(attachment.lastModifiedDateTime) ?? undefined,
    bytes,
  }
}

async function removeFiles(ids: readonly string[], { access, report }: FileContext): Promise<void> {
  if (ids.length === 0) return
  await access((db) =>
    db.transaction(async (tx) => {
      for (const id of ids) if (await removeAttachment(tx, id)) report.files.deleted += 1
    }),
  )
}

/** Copies the files of the tasks, in batches. One that fails is reported, and the next import tries it again. */
export async function importFiles(applied: readonly AppliedTask[], context: FileContext): Promise<void> {
  const { client, access, files, report, signal, onProgress } = context
  const rows = await readRows(
    access,
    applied.map(({ rowId }) => rowId),
  )
  const plans: FilePlan[] = []
  for (const entry of applied) {
    const { task, listName } = entry.incoming
    if (task.attachments === undefined) {
      const item = { list: listName, title: task.title ?? "", taskId: entry.rowId }
      report.record("task", [{ field: "attachments", outcome: "lost", reason: "detailsUnreadable" }], item)
    } else plans.push(await planTask(entry, rows.get(entry.rowId) ?? [], context))
  }
  const known = plans.flatMap((plan) => plan.known)
  const missing = plans.flatMap((plan) => plan.missing)
  const total = known.length + missing.length
  report.files.read += total
  report.files.unchanged += known.length
  for (const file of known) report.record("file", describe(file.attachment), itemOf(file))
  await removeFiles(
    plans.flatMap((plan) => plan.removedIds),
    context,
  )

  let done = known.length
  let storageFailures = 0
  const fail = (file: FoundFile, reason: "fileUnreadable" | "fileNotSaved") =>
    report.record(
      "file",
      [{ field: "contentBytes", outcome: "lost", reason, value: file.attachment.name ?? "" }],
      itemOf(file),
    )
  const downloadOne = async (file: FoundFile) => {
    const bytes = await download(client, file)
    done += 1
    onProgress?.(done, total)
    return { file, bytes }
  }
  onProgress?.(done, total)
  for (const batch of batchesOf(missing)) {
    throwIfCancelled(signal)
    if (storageFailures >= MAX_STORAGE_FAILURES) {
      for (const file of batch) fail(file, "fileNotSaved")
      continue
    }
    const downloaded = await Promise.all(batch.map(downloadOne))
    const readable = downloaded.flatMap(({ file, bytes }) => (bytes ? [{ file, bytes }] : []))
    for (const { file, bytes } of downloaded) if (!bytes) fail(file, "fileUnreadable")
    const results = await addAttachments(
      access,
      files,
      readable.map(({ file, bytes }) => additionOf(file, bytes)),
    )
    for (const [position, { file, bytes }] of readable.entries()) {
      const result = results[position]
      if (result?.status === "fulfilled") {
        report.record("file", describe(file.attachment), itemOf(file))
        report.files.created += 1
        report.files.bytes += bytes.length
      } else {
        fail(file, "fileNotSaved")
        storageFailures += isFileError(result?.reason, "storage-full") ? MAX_STORAGE_FAILURES : 1
      }
    }
  }
}
