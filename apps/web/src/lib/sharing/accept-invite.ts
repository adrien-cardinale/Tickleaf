import { type Db, members, type SpaceRow, spaces } from "@tickleaf/db"
import { eq } from "@tickleaf/db/orm"
import { z } from "zod"
import { deriveVault, fromBase64 } from "@/lib/crypto/envelope"
import { MASTER_KEY_BYTES } from "@/lib/crypto/master-key"
import { labels } from "@/lib/labels"
import { nowIso, touched } from "@/lib/services/clock"
import type { DbAccess } from "@/lib/sync/sync-transport"
import { type InviteLink, parseInviteLink } from "./invite-link"
import { type MemberKeys, memberKeysFor } from "./member-keys"
import { readerIdOf, takeInvitationKey } from "./remote-invitations"
import { LogGoneError, nowOf, openRemoteLog, type RemoteEntry, type SharingRemote } from "./remote-log"
import { isLogClosed, membersIn, type RemoteMember } from "./remote-members"
import { forgetLog } from "./space-rows"
import { freeColor, getSpace, newMember, requireSpace, spaceIdOf } from "./spaces"

const invitationSchema = z.object({
  invite: z.object({
    id: z.string(),
    space: z.string(),
    from: z.string(),
    /** Absent from the links made by older versions. */
    lists: z.array(z.string()).optional(),
    expiresAt: z.iso.datetime(),
  }),
})

export type Invitation = {
  spaceId: string
  spaceName: string
  inviterName: string
  /** The lists shared when the link was made, to say what one is invited to. */
  listNames: string[]
  expiresAt: string
}

type OpenedInvitation = Invitation & { serverUrl: string; link: InviteLink }

function goneInvite(error: unknown): unknown {
  if (!(error instanceof LogGoneError)) return error
  const { expiredInvite, revokedInvite } = labels.sharing.errors
  return new Error(error.isExpired ? expiredInvite : revokedInvite)
}

async function readLog(remote: SharingRemote, serverUrl: string, key: Uint8Array): Promise<RemoteEntry[]> {
  try {
    return await openRemoteLog(remote, serverUrl, await deriveVault(key)).read()
  } catch (error) {
    throw goneInvite(error)
  }
}

async function openInvitation(remote: SharingRemote, text: string): Promise<OpenedInvitation> {
  const link = await parseInviteLink(text)
  const { serverUrl, secret } = link
  const [entry] = await readLog(remote, serverUrl, secret)
  if (!entry) throw new Error(labels.sharing.errors.revokedInvite)
  const parsed = invitationSchema.safeParse(entry.plain)
  if (!parsed.success) throw new Error(labels.sharing.errors.invalidInvite)
  const { id, space, from, lists = [], expiresAt } = parsed.data.invite
  if (Date.parse(expiresAt) <= nowOf(remote).getTime()) throw new Error(labels.sharing.errors.expiredInvite)
  return { link, serverUrl, spaceId: id, spaceName: space, inviterName: from, listNames: lists, expiresAt }
}

/** What to show before joining: the name of the space, who sent the link and the lists it holds. */
export async function readInvitation(remote: SharingRemote, link: string): Promise<Invitation> {
  const { serverUrl: _, link: __, ...invitation } = await openInvitation(remote, link)
  return invitation
}

/** `joinedWith`: what the relay noted when I took the key. */
type Joining = {
  key: string
  id: string
  invitation: OpenedInvitation
  me: MemberKeys
  memberName: string
  joinedWith: string
}

/** The relay notes that I have the key, so it is only asked for once the person agreed to join. */
async function takeKey(remote: SharingRemote, { link, spaceId }: OpenedInvitation) {
  const { invalidInvite } = labels.sharing.errors
  const joinedWith = await readerIdOf(remote, (await deriveVault(link.secret)).credentials.userId)
  const key = await takeInvitationKey(remote, link, joinedWith).catch((error) => {
    throw goneInvite(error)
  })
  if (key === null || !z.base64().safeParse(key).success) throw new Error(invalidInvite)
  const isWhole = fromBase64(key).length === MASTER_KEY_BYTES
  if (!isWhole || (await spaceIdOf(fromBase64(key))) !== spaceId) throw new Error(invalidInvite)
  return { key, joinedWith }
}

async function insertSpace(db: Db, { id, key, invitation, me }: Joining): Promise<void> {
  const timestamp = nowIso()
  const { serverUrl, spaceName } = invitation
  const joined = { name: spaceName.trim(), key, serverUrl, memberId: me.id, deletedAt: null }
  await db
    .insert(spaces)
    .values({ id, ...joined, createdAt: timestamp, updatedAt: timestamp })
    .onConflictDoUpdate({ target: spaces.id, set: { ...joined, ...touched() } })
}

async function insertMyself(db: Db, joining: Joining, others: readonly RemoteMember[]): Promise<void> {
  const { id, me, memberName, joinedWith } = joining
  const known = others.find((member) => member.id === me.id)
  const isMember = known !== undefined && known.deletedAt === null
  const color = freeColor(others.filter((member) => member.deletedAt === null).map((member) => member.color))
  const profile = isMember ? known : { name: memberName, color }
  const member = newMember(me, id, profile)
  if (!known) {
    await db
      .insert(members)
      .values({ ...member, joinedWith })
      .onConflictDoNothing()
    return
  }
  // Someone who left and comes back: the row is there already, and the new values must win over its tombstone.
  const { createdAt, clocks, deletedAt, leftFrom, farewell } = known
  const returning = { ...member, createdAt, clocks, deletedAt, leftFrom, farewell, joinedWith: known.joinedWith }
  await db.insert(members).values(returning).onConflictDoNothing()
  if (!isMember) {
    const { name, color } = member
    await db
      .update(members)
      .set({
        name,
        color,
        publicKey: me.publicKey,
        deletedAt: null,
        leftFrom: null,
        farewell: null,
        joinedWith,
        ...touched(),
      })
      .where(eq(members.id, me.id))
  }
}

/**
 * Joins a space. It needs no relay for the personal tasks: the space keeps its own address. Joining again, from this
 * device or another one of mine, gives the same member instead of a second one.
 */
export async function acceptInvite(
  access: DbAccess,
  remote: SharingRemote,
  link: string,
  memberName: string,
): Promise<SpaceRow> {
  const invitation = await openInvitation(remote, link)
  const id = invitation.spaceId
  const joined = await access((db) => getSpace(db, id))
  if (joined) return joined
  const { key, joinedWith } = await takeKey(remote, invitation)
  const entries = await readLog(remote, invitation.serverUrl, fromBase64(key))
  if (await isLogClosed(entries)) throw new Error(labels.sharing.errors.revokedInvite)
  const me = await memberKeysFor(remote.masterKey, id)
  const joining = { key, id, invitation, me, memberName, joinedWith }
  return access((db) =>
    db.transaction(async (tx) => {
      await forgetLog(tx, id)
      await insertSpace(tx, joining)
      await insertMyself(tx, joining, membersIn(entries))
      return requireSpace(tx, id)
    }),
  )
}
