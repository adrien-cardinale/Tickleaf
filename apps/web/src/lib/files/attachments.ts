import type { Attachment } from "@tickleaf/core"
import { attachments, type Db, tasks } from "@tickleaf/db"
import { and, asc, eq, isNull, max } from "@tickleaf/db/orm"
import { toHex } from "@/lib/crypto/envelope"
import { sha256 } from "@/lib/crypto/primitives"
import { labels } from "@/lib/labels"
import { createSerialQueue } from "@/lib/local-db/serial-queue"
import { newId, nowIso, touched } from "@/lib/services/clock"
import type { DbAccess } from "@/lib/sync/sync-transport"
import { FileError, MAX_FILE_BYTES } from "./file-error"
import type { FileStore } from "./file-store"

export const UNKNOWN_CONTENT_TYPE = "application/octet-stream"

export type NewAttachment = { name: string; contentType: string; bytes: Uint8Array }

// The cleanup must not run between the writing of a content and that of its row.
export const contentQueue = createSerialQueue()

const notDeleted = isNull(attachments.deletedAt)

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  return toHex(await sha256(bytes))
}

export async function listAttachments(db: Db): Promise<Attachment[]> {
  return db.select().from(attachments).where(notDeleted).orderBy(asc(attachments.position), asc(attachments.createdAt))
}

export async function listTaskAttachments(db: Db, taskId: string): Promise<Attachment[]> {
  return db
    .select()
    .from(attachments)
    .where(and(notDeleted, eq(attachments.taskId, taskId)))
    .orderBy(asc(attachments.position), asc(attachments.createdAt))
}

async function spaceOfTask(db: Db, taskId: string): Promise<string | null> {
  const [task] = await db
    .select({ spaceId: tasks.spaceId })
    .from(tasks)
    .where(and(eq(tasks.id, taskId), isNull(tasks.deletedAt)))
  if (!task) throw new Error(labels.errors.taskNotFound(taskId))
  return task.spaceId
}

async function nextPosition(db: Db, taskId: string): Promise<number> {
  const [row] = await db
    .select({ value: max(attachments.position) })
    .from(attachments)
    .where(eq(attachments.taskId, taskId))
  return (row?.value ?? -1) + 1
}

type FileDescription = Pick<Attachment, "name" | "contentType" | "size" | "sha256">

async function insertAttachment(db: Db, taskId: string, file: FileDescription): Promise<Attachment> {
  const timestamp = nowIso()
  const attachment: Attachment = {
    id: newId(),
    taskId,
    name: file.name,
    contentType: file.contentType,
    size: file.size,
    sha256: file.sha256,
    position: await nextPosition(db, taskId),
    spaceId: await spaceOfTask(db, taskId),
    createdAt: timestamp,
    updatedAt: timestamp,
  }
  await db.insert(attachments).values(attachment)
  return attachment
}

export async function addAttachment(
  access: DbAccess,
  files: FileStore,
  taskId: string,
  { name, contentType, bytes }: NewAttachment,
): Promise<Attachment> {
  if (bytes.length > MAX_FILE_BYTES) throw new FileError("too-large")
  const file: FileDescription = {
    name: name.trim() || labels.files.unnamed,
    contentType: contentType.trim().toLowerCase() || UNKNOWN_CONTENT_TYPE,
    size: bytes.length,
    sha256: await sha256Hex(bytes),
  }
  return contentQueue(async () => {
    await files.put(file.sha256, bytes)
    return access((db) => db.transaction((tx) => insertAttachment(tx, taskId, file)))
  })
}

/** Gives the target task its own rows for the same files, in the space of that task. The contents follow by themselves. */
export async function copyAttachments(db: Db, fromTaskId: string, toTaskId: string): Promise<Attachment[]> {
  const copies: Attachment[] = []
  for (const attachment of await listTaskAttachments(db, fromTaskId)) {
    copies.push(await insertAttachment(db, toTaskId, attachment))
  }
  return copies
}

/** The content held by this device, checked against the hash of the row, or null when it still has to be downloaded. */
export async function readAttachment(
  files: FileStore,
  attachment: Pick<Attachment, "sha256" | "size">,
): Promise<Uint8Array | null> {
  const bytes = await files.get(attachment.sha256)
  if (bytes === null || bytes.length !== attachment.size) return null
  return (await sha256Hex(bytes)) === attachment.sha256 ? bytes : null
}

async function setDeletedAt(db: Db, id: string, deletedAt: string | null): Promise<Attachment | null> {
  const [previous] = await db.select().from(attachments).where(eq(attachments.id, id))
  if (!previous || (previous.deletedAt === null) === (deletedAt === null)) return null
  const stamp = touched()
  await db
    .update(attachments)
    .set({ deletedAt, clocks: { ...previous.clocks, deletedAt: stamp.updatedAt }, ...stamp })
    .where(eq(attachments.id, id))
  return previous
}

/** Hides the file at once. Its content is kept for a while, so that restoreAttachment can bring it back. */
export function removeAttachment(db: Db, id: string): Promise<Attachment | null> {
  return setDeletedAt(db, id, nowIso())
}

export async function restoreAttachment(db: Db, id: string): Promise<void> {
  await setDeletedAt(db, id, null)
}
