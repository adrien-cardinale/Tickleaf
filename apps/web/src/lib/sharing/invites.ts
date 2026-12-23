import type { Space } from "@tickleaf/core"
import { type Db, members, type SpaceRow, spaces } from "@tickleaf/db"
import { eq } from "@tickleaf/db/orm"
import { z } from "zod"
import { deriveBytes, deriveVault, fromBase64, fromBase64Url, toBase64Url } from "@/lib/crypto/envelope"
import { MASTER_KEY_BYTES } from "@/lib/crypto/master-key"
import { labels } from "@/lib/labels"
import { nowIso, touched } from "@/lib/services/clock"
import { memberRowSchema } from "@/lib/sync/sync-schemas"
import type { DbAccess } from "@/lib/sync/sync-transport"
import {
  formatAppInviteLink,
  formatInviteLink,
  INVITE_SECRET_BYTES,
  type InviteLink,
  parseInviteLink,
} from "./invite-link"
import { type MemberKeys, memberKeysFor } from "./member-keys"
import { LogGoneError, nowOf, openRemoteLog, type RemoteEntry, type SharingRemote } from "./remote-log"
import { readRotation } from "./rotation-notice"
import { forgetLog } from "./space-rows"
import { freeColor, getSpace, newMember, requireSpace, spaceIdOf } from "./spaces"

const DAY_MS = 24 * 60 * 60 * 1000
export const DEFAULT_INVITE_DAYS = 7
export const MAX_INVITE_DAYS = 90
const MAX_LIST_NAMES = 20

const invitationSchema = z.object({
  invite: z.object({
    key: z.base64().refine((key) => fromBase64(key).length === MASTER_KEY_BYTES),
    space: z.string(),
    from: z.string(),
    /** Absent from the links made by older versions. */
    lists: z.array(z.string()).optional(),
    expiresAt: z.iso.datetime(),
  }),
})

const inviteNoteSchema = z.object({
  added: z.object({ secret: z.string(), expiresAt: z.iso.datetime() }).optional(),
  revoked: z.string().optional(),
})

export type Invite = { id: string; link: string; appLink: string; expiresAt: string }

export type Invitation = {
  spaceId: string
  spaceName: string
  inviterName: string
  /** The lists shared when the link was made, to say what one is invited to. */
  listNames: string[]
  expiresAt: string
}

type OpenedInvitation = Invitation & { serverUrl: string; key: string }

type SharedLog = Pick<Space, "id" | "serverUrl">

async function describeInvite(link: InviteLink, expiresAt: string): Promise<Invite> {
  const { userId } = (await deriveVault(link.secret)).credentials
  return { id: userId, link: formatInviteLink(link), appLink: formatAppInviteLink(link), expiresAt }
}

// My invitations to a space, in a log of their own that only my devices can open: any of them can revoke one.
async function openInviteBook(remote: SharingRemote, space: SharedLog) {
  const vault = await deriveVault(await deriveBytes(remote.masterKey, `space-invites/${space.id}`))
  return openRemoteLog(remote, space.serverUrl, vault)
}

/** My invitations that were not revoked, the expired ones included until one of my devices deletes them. */
export async function listInvites(remote: SharingRemote, space: SharedLog): Promise<Invite[]> {
  const invites = new Map<string, Invite>()
  for (const { plain } of await (await openInviteBook(remote, space)).read()) {
    const note = inviteNoteSchema.safeParse(plain)
    if (!note.success) continue
    const { added, revoked } = note.data
    if (revoked !== undefined) invites.delete(revoked)
    if (added === undefined) continue
    const link = { serverUrl: space.serverUrl, secret: fromBase64Url(added.secret) }
    const invite = await describeInvite(link, added.expiresAt)
    invites.set(invite.id, invite)
  }
  return [...invites.values()]
}

function expiryAfter(now: Date, days: number): string {
  const kept = Math.min(Math.max(days, 0), MAX_INVITE_DAYS)
  return new Date(now.getTime() + kept * DAY_MS).toISOString()
}

export type InviteOptions = { inviterName: string; expiresInDays?: number; listNames?: readonly string[] }

/** Leaves an invitation on the relay of the space. Anyone who has the link can join until it expires or is revoked. */
export async function createInvite(
  remote: SharingRemote,
  space: Space,
  { inviterName, expiresInDays = DEFAULT_INVITE_DAYS, listNames = [] }: InviteOptions,
): Promise<Invite> {
  const secret = crypto.getRandomValues(new Uint8Array(INVITE_SECRET_BYTES))
  const expiresAt = expiryAfter(nowOf(remote), expiresInDays)
  await (await openInviteBook(remote, space)).append({ added: { secret: toBase64Url(secret), expiresAt } })
  const log = openRemoteLog(remote, space.serverUrl, await deriveVault(secret))
  const lists = listNames.slice(0, MAX_LIST_NAMES)
  await log.append({ invite: { key: space.key, space: space.name, from: inviterName, lists, expiresAt } })
  return describeInvite({ serverUrl: space.serverUrl, secret }, expiresAt)
}

export async function revokeInvite(remote: SharingRemote, space: SharedLog, id: string): Promise<void> {
  const invite = (await listInvites(remote, space)).find((candidate) => candidate.id === id)
  if (!invite) return
  const { secret } = await parseInviteLink(invite.link)
  await openRemoteLog(remote, space.serverUrl, await deriveVault(secret)).remove()
  await (await openInviteBook(remote, space)).append({ revoked: id })
}

async function revokeWhere(
  remote: SharingRemote,
  space: SharedLog,
  matches: (invite: Invite) => boolean,
): Promise<void> {
  for (const invite of (await listInvites(remote, space)).filter(matches)) await revokeInvite(remote, space, invite.id)
}

export function deleteExpiredInvites(remote: SharingRemote, space: SharedLog): Promise<void> {
  const now = nowOf(remote).getTime()
  return revokeWhere(remote, space, ({ expiresAt }) => Date.parse(expiresAt) <= now)
}

export function revokeAllInvites(remote: SharingRemote, space: SharedLog): Promise<void> {
  return revokeWhere(remote, space, () => true)
}

async function readLog(remote: SharingRemote, serverUrl: string, key: Uint8Array): Promise<RemoteEntry[]> {
  try {
    return await openRemoteLog(remote, serverUrl, await deriveVault(key)).read()
  } catch (error) {
    throw error instanceof LogGoneError ? new Error(labels.sharing.errors.revokedInvite) : error
  }
}

async function openInvitation(remote: SharingRemote, text: string): Promise<OpenedInvitation> {
  const { serverUrl, secret } = await parseInviteLink(text)
  const [entry] = await readLog(remote, serverUrl, secret)
  if (!entry) throw new Error(labels.sharing.errors.revokedInvite)
  const parsed = invitationSchema.safeParse(entry.plain)
  if (!parsed.success) throw new Error(labels.sharing.errors.invalidInvite)
  const { key, space, from, lists = [], expiresAt } = parsed.data.invite
  if (Date.parse(expiresAt) <= nowOf(remote).getTime()) throw new Error(labels.sharing.errors.expiredInvite)
  const spaceId = await spaceIdOf(fromBase64(key))
  return { serverUrl, key, spaceId, spaceName: space, inviterName: from, listNames: lists, expiresAt }
}

/** What to show before joining: the name of the space, who sent the link and the lists it holds. */
export async function readInvitation(remote: SharingRemote, link: string): Promise<Invitation> {
  const { serverUrl: _, key: __, ...invitation } = await openInvitation(remote, link)
  return invitation
}

type RemoteMember = z.infer<typeof memberRowSchema>

const membersPayloadSchema = z.object({ members: z.array(z.unknown()) })

/** The members a log knows, each in its latest version. Rows that don't look like a member are skipped. */
export function membersIn(entries: readonly RemoteEntry[]): RemoteMember[] {
  const latest = new Map<string, RemoteMember>()
  for (const { plain } of entries) {
    const payload = membersPayloadSchema.safeParse(plain)
    for (const row of payload.success ? payload.data.members : []) {
      const { data: member } = memberRowSchema.safeParse(row)
      const known = member && latest.get(member.id)
      if (member && (!known || known.updatedAt <= member.updatedAt)) latest.set(member.id, member)
    }
  }
  return [...latest.values()]
}

type Joining = { key: string; id: string; invitation: OpenedInvitation; me: MemberKeys; memberName: string }

async function insertSpace(db: Db, { id, key, invitation, me }: Joining): Promise<void> {
  const timestamp = nowIso()
  const { serverUrl, spaceName } = invitation
  const joined = { name: spaceName.trim(), key, serverUrl, memberId: me.id, deletedAt: null }
  await db
    .insert(spaces)
    .values({ id, ...joined, createdAt: timestamp, updatedAt: timestamp })
    .onConflictDoUpdate({ target: spaces.id, set: { ...joined, ...touched() } })
}

async function insertMyself(db: Db, { id, me, memberName }: Joining, others: readonly RemoteMember[]): Promise<void> {
  const known = others.find((member) => member.id === me.id)
  const isMember = known !== undefined && known.deletedAt === null
  const color = freeColor(others.filter((member) => member.deletedAt === null).map((member) => member.color))
  const profile = isMember ? known : { name: memberName, color }
  const member = newMember(me, id, profile)
  if (!known) {
    await db.insert(members).values(member).onConflictDoNothing()
    return
  }
  // Someone who left and comes back: the row is there already, and the new values must win over its tombstone.
  const returning = { ...member, createdAt: known.createdAt, clocks: known.clocks, deletedAt: known.deletedAt }
  await db.insert(members).values(returning).onConflictDoNothing()
  if (!isMember) {
    const { name, color } = member
    await db
      .update(members)
      .set({ name, color, publicKey: me.publicKey, deletedAt: null, ...touched() })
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
  const key = fromBase64(invitation.key)
  const id = invitation.spaceId
  const joined = await access((db) => getSpace(db, id))
  if (joined) return joined
  const entries = await readLog(remote, invitation.serverUrl, key)
  if (entries.some(({ plain }) => readRotation(plain))) throw new Error(labels.sharing.errors.revokedInvite)
  const me = await memberKeysFor(remote.masterKey, id)
  const joining = { key: invitation.key, id, invitation, me, memberName }
  return access((db) =>
    db.transaction(async (tx) => {
      await forgetLog(tx, id)
      await insertSpace(tx, joining)
      await insertMyself(tx, joining, membersIn(entries))
      return requireSpace(tx, id)
    }),
  )
}
