import { type Member, PROJECT_COLORS, type ProjectColor, type Space } from "@tickleaf/core"
import { type Db, type MemberRow, members, type SpaceRow, spaces } from "@tickleaf/db"
import { and, asc, eq, isNull } from "@tickleaf/db/orm"
import { deriveVault, fromBase64, toBase64, type Vault } from "@/lib/crypto/envelope"
import { generateMasterKey } from "@/lib/crypto/master-key"
import { labels } from "@/lib/labels"
import { nowIso, touched } from "@/lib/services/clock"
import { parseServerUrl } from "@/lib/sync/server-url"
import { type MemberKeys, memberKeysFor } from "./member-keys"
import { successorOf } from "./space-rows"

export type NewSpace = {
  name: string
  memberName: string
  serverUrl: string
  masterKey: Uint8Array
  color?: ProjectColor
}

const active = isNull(spaces.deletedAt)

export function spaceVault({ key }: Pick<Space, "key">): Promise<Vault> {
  return deriveVault(fromBase64(key))
}

export async function spaceIdOf(key: Uint8Array): Promise<string> {
  return (await deriveVault(key)).credentials.userId
}

// The web app talks to the relay that serves it without knowing its address, which an invitation has to spell out.
function absoluteServerUrl(serverUrl: string): string {
  const origin = typeof window === "undefined" ? "" : window.location.origin
  const absolute = parseServerUrl(serverUrl === "" ? origin : serverUrl)
  if (absolute === null) throw new Error(labels.sharing.errors.noServer)
  return absolute
}

export function newMember(
  { id, publicKey }: MemberKeys,
  spaceId: string,
  { name, color }: Pick<Member, "name" | "color">,
): Member {
  const timestamp = nowIso()
  return { id, spaceId, name: name.trim(), color, publicKey, createdAt: timestamp, updatedAt: timestamp }
}

export function freeColor(taken: readonly ProjectColor[]): ProjectColor {
  const colors = PROJECT_COLORS.filter((color) => color !== "gray")
  return colors.find((color) => !taken.includes(color)) ?? "gray"
}

export type SpaceDraft = { space: Space; me: Member }

export async function draftSpace(options: NewSpace): Promise<SpaceDraft> {
  const { name, memberName, serverUrl, masterKey, color = freeColor([]) } = options
  const key = generateMasterKey()
  const id = await spaceIdOf(key)
  const me = await memberKeysFor(masterKey, id)
  const timestamp = nowIso()
  const space: Space = {
    id,
    name: name.trim(),
    key: toBase64(key),
    serverUrl: absoluteServerUrl(serverUrl),
    memberId: me.id,
    createdAt: timestamp,
    updatedAt: timestamp,
  }
  return { space, me: newMember(me, id, { name: memberName, color }) }
}

export function insertSpace(db: Db, { space, me }: SpaceDraft): Promise<Space> {
  return db.transaction(async (tx) => {
    await tx.insert(spaces).values(space)
    await tx.insert(members).values(me)
    return space
  })
}

export async function createSpace(db: Db, options: NewSpace): Promise<Space> {
  return insertSpace(db, await draftSpace(options))
}

export function listSpaces(db: Db): Promise<SpaceRow[]> {
  return db.select().from(spaces).where(active).orderBy(asc(spaces.createdAt))
}

export async function getSpace(db: Db, id: string): Promise<SpaceRow | null> {
  const [space] = await db
    .select()
    .from(spaces)
    .where(and(eq(spaces.id, id), active))
  return space ?? null
}

/**
 * The space, under the key it has now: the id someone kept may be one or several keys old. Use the id of the row it
 * returns, not the one it was given.
 */
export async function requireSpace(db: Db, id: string): Promise<SpaceRow> {
  const [known] = await db.select().from(spaces).where(eq(spaces.id, id))
  const space = known?.deletedAt ? await successorOf(db, known) : known
  if (!space) throw new Error(labels.sharing.errors.spaceNotFound)
  return space
}

/** The name I give to the space, on my devices only: the other members keep theirs. */
export async function renameSpace(db: Db, id: string, name: string): Promise<void> {
  await db
    .update(spaces)
    .set({ name: name.trim(), ...touched() })
    .where(eq(spaces.id, id))
}

export function listMembers(db: Db, spaceId: string): Promise<MemberRow[]> {
  return db
    .select()
    .from(members)
    .where(and(eq(members.spaceId, spaceId), isNull(members.deletedAt)))
    .orderBy(asc(members.createdAt))
}

/** Changes how the other members see me in one space. */
export async function updateOwnMember(
  db: Db,
  spaceId: string,
  patch: Partial<Pick<Member, "name" | "color">>,
): Promise<void> {
  const { memberId } = await requireSpace(db, spaceId)
  await db
    .update(members)
    .set({ ...patch, ...touched() })
    .where(eq(members.id, memberId))
}
