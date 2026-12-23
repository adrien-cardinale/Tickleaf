import { bytesToHex } from "@noble/hashes/utils.js"
import type { ImportSource } from "@tickleaf/core"
import { attachments, type Db, tasks } from "@tickleaf/db"
import { and, eq, inArray, isNull } from "@tickleaf/db/orm"
import { sha256 } from "@/lib/crypto/primitives"
import type { DbAccess } from "@/lib/sync/sync-client"
import type { AppliedTask } from "./apply-tasks"
import type { FileStore } from "./file-store"
import { type GraphClient, GraphRefusal } from "./graph-client"
import { parseTimestamp } from "./graph-dates"
import type { GraphAttachment } from "./graph-types"
import { throwIfCancelled } from "./import-error"
import { taskPath } from "./read-account"
import type { ImportStamps } from "./reconcile"
import type { MappedField, ReportBuilder } from "./report"
import { fileKeyFor, rowIdFor } from "./source-ids"

const PARALLEL_TASKS = 3
const UNKNOWN_TYPE = "application/octet-stream"
/** Once the storage has refused this many files, asking Microsoft for more is pointless. */
const MAX_STORAGE_FAILURES = 3

export type FileContext = {
  client: GraphClient
  access: DbAccess
  files: FileStore
  stamps: ImportStamps
  report: ReportBuilder
  signal?: AbortSignal
  onProgress?: (done: number, total: number) => void
}

type SavedFile = { key: string; position: number; name: string; contentType: string; size: number; sha256: string }

type FileWork = { applied: AppliedTask; found: GraphAttachment[] }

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

async function download(client: GraphClient, path: string, attachment: GraphAttachment): Promise<Uint8Array | null> {
  if (typeof attachment.contentBytes === "string") return fromBase64(attachment.contentBytes)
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

function savedKeysOf(source: ImportSource | null): string[] {
  return source?.extra?.files?.split(",").filter((key) => key !== "") ?? []
}

function describe(attachment: GraphAttachment): MappedField[] {
  const fields: MappedField[] = [{ field: "contentBytes", outcome: "moved" }]
  for (const field of ["name", "contentType", "size"] as const) {
    if (attachment[field] !== null && attachment[field] !== undefined) fields.push({ field, outcome: "moved" })
  }
  if (parseTimestamp(attachment.lastModifiedDateTime)) {
    fields.push({ field: "lastModifiedDateTime", outcome: "lost", reason: "technicalDate" })
  }
  return fields
}

/** Writes the rows of the files just saved, and remembers on the task which source files it has. */
async function recordFiles(
  db: Db,
  { rowId, spaceId }: AppliedTask,
  saved: readonly SavedFile[],
  removedKeys: readonly string[],
  { imported }: ImportStamps,
): Promise<number> {
  const [task] = await db.select().from(tasks).where(eq(tasks.id, rowId))
  if (!task?.source) return 0
  const later = (timestamp: string) => (timestamp > imported ? timestamp : imported)
  for (const { key, ...file } of saved) {
    const values = { ...file, taskId: rowId, spaceId, updatedAt: imported, deletedAt: null, syncVersion: null }
    await db
      .insert(attachments)
      .values({ id: rowIdFor("file", key), createdAt: imported, ...values })
      .onConflictDoUpdate({ target: attachments.id, set: { ...values, clocks: { deletedAt: imported } } })
  }
  const removed = await db
    .select()
    .from(attachments)
    .where(
      and(
        inArray(
          attachments.id,
          removedKeys.map((key) => rowIdFor("file", key)),
        ),
        isNull(attachments.deletedAt),
      ),
    )
  for (const row of removed) {
    const clocks = { ...row.clocks, deletedAt: imported }
    const changes = { deletedAt: imported, updatedAt: later(row.updatedAt), syncVersion: null, clocks }
    await db.update(attachments).set(changes).where(eq(attachments.id, row.id))
  }
  const keys = [...savedKeysOf(task.source).filter((key) => !removedKeys.includes(key)), ...saved.map(({ key }) => key)]
  const { files: _, ...extra } = task.source.extra ?? {}
  const source = { ...task.source, extra: keys.length === 0 ? extra : { ...extra, files: keys.join(",") } }
  await db
    .update(tasks)
    .set({ source, updatedAt: later(task.updatedAt), syncVersion: null, clocks: { ...task.clocks, source: imported } })
    .where(eq(tasks.id, rowId))
  return removed.length
}

/** Copies the files of the tasks, a few at a time. One that fails is reported, and the next import tries it again. */
export async function importFiles(applied: readonly AppliedTask[], context: FileContext): Promise<void> {
  const { client, access, files, stamps, report, signal, onProgress } = context
  const works: FileWork[] = []
  for (const entry of applied) {
    const { task, listName } = entry.incoming
    if (task.attachments !== undefined) works.push({ applied: entry, found: task.attachments })
    else {
      const item = { list: listName, title: task.title ?? "", taskId: entry.rowId }
      report.record("task", [{ field: "attachments", outcome: "lost", reason: "detailsUnreadable" }], item)
    }
  }
  const total = works.reduce((sum, { found }) => sum + found.length, 0)
  report.files.read += total
  let done = 0
  let storageFailures = 0

  const saveFile = async (work: FileWork, attachment: GraphAttachment, position: number): Promise<SavedFile | null> => {
    const { task, listId, listName } = work.applied.incoming
    const name = attachment.name ?? ""
    const item = { list: listName, title: task.title ?? "", taskId: work.applied.rowId }
    const fail = (reason: "fileUnreadable" | "fileNotSaved") => {
      report.record("file", [{ field: "contentBytes", outcome: "lost", reason, value: name }], item)
      return null
    }
    if (storageFailures >= MAX_STORAGE_FAILURES) return fail("fileNotSaved")
    const path = `${taskPath(listId, task.id)}/attachments/${encodeURIComponent(attachment.id)}`
    const bytes = await download(client, path, attachment)
    if (bytes === null) return fail("fileUnreadable")
    const key = fileKeyFor(task.id, attachment.id)
    try {
      await files.put(rowIdFor("file", key), bytes)
    } catch {
      storageFailures += 1
      return fail("fileNotSaved")
    }
    report.record("file", describe(attachment), item)
    report.files.created += 1
    report.files.bytes += bytes.length
    const digest = bytesToHex(await sha256(bytes))
    return {
      key,
      position,
      name,
      contentType: attachment.contentType || UNKNOWN_TYPE,
      size: bytes.length,
      sha256: digest,
    }
  }

  const importTask = async (work: FileWork): Promise<void> => {
    const { applied: entry, found } = work
    const [row] = await access((db) => db.select({ source: tasks.source }).from(tasks).where(eq(tasks.id, entry.rowId)))
    const known = savedKeysOf(row?.source ?? null)
    const keys = found.map((attachment) => fileKeyFor(entry.incoming.task.id, attachment.id))
    const saved: SavedFile[] = []
    for (const [position, attachment] of found.entries()) {
      throwIfCancelled(signal)
      if (known.includes(keys[position] ?? "")) {
        report.record("file", describe(attachment), { list: "", title: "", taskId: entry.rowId })
        report.files.unchanged += 1
      } else {
        const file = await saveFile(work, attachment, position)
        if (file) saved.push(file)
      }
      done += 1
      onProgress?.(done, total)
    }
    const removedKeys = known.filter((key) => !keys.includes(key))
    if (saved.length === 0 && removedKeys.length === 0) return
    report.files.deleted += await access((db) =>
      db.transaction((tx) => recordFiles(tx, entry, saved, removedKeys, stamps)),
    )
    await Promise.all(removedKeys.map((key) => files.delete(rowIdFor("file", key)).catch(() => undefined)))
  }

  const queue = works.filter(({ applied: entry, found }) => found.length > 0 || entry.hasFiles)
  const work = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) await importTask(next)
  }
  await Promise.all(Array.from({ length: PARALLEL_TASKS }, work))
}
