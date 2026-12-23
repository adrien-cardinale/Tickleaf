import type { Attachment } from "@tickleaf/core"
import { attachments, type Db, fileGrants, fileOrigins, spaces } from "@tickleaf/db"
import { and, eq, inArray, isNull } from "@tickleaf/db/orm"
import { touched } from "@/lib/services/clock"

// A member of a space can add a row for any fingerprint, also that of a file I keep elsewhere. This device sends a
// content to a space only when somebody here added it there, or when it came from there.

type NamedFile = Pick<Attachment, "id" | "sha256" | "spaceId">

export type Provenance = {
  /** Whether the space of the row may receive the content that this device holds. */
  isKnown: boolean
  /** The row and those it was copied from. */
  ids: Set<string>
  /** The spaces of these rows. My personal log is not among them: what it holds proves nothing. */
  spaceIds: Set<string>
}

export async function grantContent(db: Db, spaceId: string | null, sha256: string): Promise<void> {
  if (spaceId !== null) await db.insert(fileGrants).values({ spaceId, sha256 }).onConflictDoNothing()
}

/** A content came from the log of a space: it may go back there, and wherever a file was copied to from there. */
export async function noteReceived(db: Db, spaceId: string | null, sha256: string): Promise<void> {
  if (spaceId === null) return
  await grantContent(db, spaceId, sha256)
  const settled = and(
    eq(fileOrigins.sha256, sha256),
    inArray(fileOrigins.fromSpaceId, await withOlderKeys(db, spaceId)),
  )
  const copies = await db
    .select({ spaceId: attachments.spaceId })
    .from(attachments)
    .innerJoin(fileOrigins, eq(fileOrigins.id, attachments.id))
    .where(settled)
  for (const copy of copies) await grantContent(db, copy.spaceId, sha256)
  await db.delete(fileOrigins).where(settled)
}

// My member id stays the same from one key of a space to the next.
async function withOlderKeys(db: Db, spaceId: string): Promise<string[]> {
  const mine = db.select({ memberId: spaces.memberId }).from(spaces).where(eq(spaces.id, spaceId))
  const known = await db.select({ id: spaces.id }).from(spaces).where(inArray(spaces.memberId, mine))
  return [...new Set([spaceId, ...known.map(({ id }) => id)])]
}

async function isGranted(db: Db, spaceIds: readonly string[], sha256: string): Promise<boolean> {
  const [grant] = await db
    .select()
    .from(fileGrants)
    .where(and(inArray(fileGrants.spaceId, [...spaceIds]), eq(fileGrants.sha256, sha256)))
    .limit(1)
  return grant !== undefined
}

async function originOf(db: Db, { id, sha256 }: NamedFile): Promise<NamedFile | null> {
  const [origin] = await db
    .select()
    .from(fileOrigins)
    .where(and(eq(fileOrigins.id, id), eq(fileOrigins.sha256, sha256)))
  if (origin) return { id: origin.fromId, sha256, spaceId: origin.fromSpaceId }
  // Moved from my personal lists by another of my devices.
  const [moved] = await db
    .select({ id: attachments.id })
    .from(attachments)
    .where(and(eq(attachments.movedTo, id), eq(attachments.sha256, sha256), isNull(attachments.spaceId)))
    .limit(1)
  return moved ? { id: moved.id, sha256, spaceId: null } : null
}

export async function provenanceOf(db: Db, file: NamedFile): Promise<Provenance> {
  const found: Provenance = { isKnown: false, ids: new Set(), spaceIds: new Set() }
  let current: NamedFile | null = file
  while (current && !found.ids.has(current.id) && !found.isKnown) {
    const { id, spaceId, sha256 }: NamedFile = current
    const logs = spaceId === null ? [] : await withOlderKeys(db, spaceId)
    found.ids.add(id)
    for (const log of logs) found.spaceIds.add(log)
    current = await originOf(db, current)
    found.isKnown = spaceId === null ? current === null : await isGranted(db, logs, sha256)
  }
  return found
}

/** The person copied or moved a file: where it goes may have what this device was allowed to send where it was. */
export async function noteCopy(db: Db, from: NamedFile, to: Pick<Attachment, "id" | "spaceId">): Promise<void> {
  const { isKnown } = await provenanceOf(db, from)
  if (!isKnown) {
    const origin = { id: to.id, sha256: from.sha256, fromId: from.id, fromSpaceId: from.spaceId ?? null }
    await db.insert(fileOrigins).values(origin).onConflictDoNothing()
    return
  }
  if (to.spaceId === null || to.spaceId === undefined) return
  await grantContent(db, to.spaceId, from.sha256)
  if (from.spaceId !== null) return
  await db
    .update(attachments)
    .set({ movedTo: to.id, ...touched() })
    .where(eq(attachments.id, from.id))
}
