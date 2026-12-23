import type { Attachment } from "@tickleaf/core"
import { attachments, type Db } from "@tickleaf/db"
import { asc, isNull } from "@tickleaf/db/orm"

export async function listAttachments(db: Db): Promise<Attachment[]> {
  return db
    .select()
    .from(attachments)
    .where(isNull(attachments.deletedAt))
    .orderBy(asc(attachments.position), asc(attachments.createdAt))
}
