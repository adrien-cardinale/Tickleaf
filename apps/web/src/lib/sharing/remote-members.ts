import type { Space } from "@tickleaf/core"
import { type Db, members } from "@tickleaf/db"
import { eq } from "@tickleaf/db/orm"
import { z } from "zod"
import { memberRowSchema } from "@/lib/sync/sync-schemas"
import { memberIdOf } from "./member-keys"
import type { RemoteEntry } from "./remote-log"
import { type Rotation, readRotation } from "./rotation-notice"

export type RemoteMember = z.infer<typeof memberRowSchema>

const membersPayloadSchema = z.object({ members: z.array(z.unknown()) })

/** The members in one entry. Rows that don't look like a member are skipped. */
function rowsIn({ plain }: RemoteEntry): RemoteMember[] {
  const payload = membersPayloadSchema.safeParse(plain)
  if (!payload.success) return []
  return payload.data.members.flatMap((row) => memberRowSchema.safeParse(row).data ?? [])
}

function learn(latest: Map<string, RemoteMember>, entry: RemoteEntry): void {
  for (const member of rowsIn(entry)) {
    const known = latest.get(member.id)
    if (!known || known.updatedAt <= member.updatedAt) latest.set(member.id, member)
  }
}

/** The members a log knows, each in its latest version. */
export function membersIn(entries: readonly RemoteEntry[]): RemoteMember[] {
  const latest = new Map<string, RemoteMember>()
  for (const entry of entries) learn(latest, entry)
  return [...latest.values()]
}

/** My row as the others receive it. */
export async function ownMemberRow(db: Db, space: Pick<Space, "memberId">) {
  const [me] = await db.select().from(members).where(eq(members.id, space.memberId))
  if (!me) return null
  const { syncVersion: _, ...row } = me
  return row
}

/** Entries are missing at the start: a compaction, or someone who hides something. */
export function hasGap(entries: readonly RemoteEntry[]): boolean {
  return entries[0] !== undefined && entries[0].seq !== 1
}

/**
 * The first change of key by someone who was a member when it was written. The key alone is enough to write one: that
 * of someone who left, or who opened an invitation without joining, counts for nobody. `trusted` are members whose
 * rows may be missing from a log with a gap.
 */
export async function memberRotation(
  entries: readonly RemoteEntry[],
  trusted: ReadonlySet<string> = new Set(),
): Promise<Rotation | null> {
  const latest = new Map<string, RemoteMember>()
  for (const entry of entries) {
    const rotation = readRotation(entry.plain)
    if (!rotation) {
      learn(latest, entry)
      continue
    }
    const authorId = await memberIdOf(rotation.from)
    const author = latest.get(authorId)
    const isUnknownList = latest.size === 0 && trusted.size === 0
    if (author ? author.deletedAt === null : trusted.has(authorId) || isUnknownList) return rotation
  }
  return null
}

/** Whether a log opened by an invitation was replaced. After a gap, there is no telling who was a member. */
export async function isLogClosed(entries: readonly RemoteEntry[]): Promise<boolean> {
  if (hasGap(entries)) return entries.some(({ plain }) => readRotation(plain) !== null)
  return (await memberRotation(entries)) !== null
}
