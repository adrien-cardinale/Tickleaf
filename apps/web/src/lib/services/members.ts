import type { Member } from "@tickleaf/core"
import { type Db, members } from "@tickleaf/db"
import { asc, isNull } from "@tickleaf/db/orm"

export async function listMembers(db: Db): Promise<Member[]> {
  return db.select().from(members).where(isNull(members.deletedAt)).orderBy(asc(members.createdAt), asc(members.id))
}
