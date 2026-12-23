import type { Space } from "@tickleaf/core"
import { z } from "zod"
import { deriveBytes, deriveVault, fromBase64Url, toBase64Url } from "@/lib/crypto/envelope"
import {
  formatAppInviteLink,
  formatInviteLink,
  INVITE_SECRET_BYTES,
  type InviteLink,
  parseInviteLink,
} from "./invite-link"
import { createRemoteInvitation, withdrawInvitation } from "./remote-invitations"
import { nowOf, openRemoteLog, type SharingRemote } from "./remote-log"

const DAY_MS = 24 * 60 * 60 * 1000
export const DEFAULT_INVITE_DAYS = 7
export const MAX_INVITE_DAYS = 90
const MAX_LIST_NAMES = 20

const inviteNoteSchema = z.object({
  added: z.object({ secret: z.string(), expiresAt: z.iso.datetime() }).optional(),
  revoked: z.string().optional(),
})

/** `spaceId`: the key it opens. A link dies with its key. */
export type Invite = { id: string; spaceId: string; link: string; appLink: string; expiresAt: string }

type SharedLog = Pick<Space, "id" | "serverUrl">

async function describeInvite(spaceId: string, link: InviteLink, expiresAt: string): Promise<Invite> {
  const { userId } = (await deriveVault(link.secret)).credentials
  return { id: userId, spaceId, link: formatInviteLink(link), appLink: formatAppInviteLink(link), expiresAt }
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
    const invite = await describeInvite(space.id, link, added.expiresAt)
    invites.set(invite.id, invite)
  }
  return [...invites.values()]
}

function expiryAfter(now: Date, days: number): string {
  const kept = Math.min(Math.max(days, 0), MAX_INVITE_DAYS)
  return new Date(now.getTime() + kept * DAY_MS).toISOString()
}

export type InviteOptions = { inviterName: string; expiresInDays?: number; listNames?: readonly string[] }

/**
 * Leaves an invitation on the relay of the space. Anyone who has the link can join until it expires or is revoked.
 * `space` must be the row as it is now: a link to an older key opens nothing. The screens go through inviteToSpace.
 */
export async function createInvite(
  remote: SharingRemote,
  space: Space,
  { inviterName, expiresInDays = DEFAULT_INVITE_DAYS, listNames = [] }: InviteOptions,
): Promise<Invite> {
  const secret = crypto.getRandomValues(new Uint8Array(INVITE_SECRET_BYTES))
  const expiresAt = expiryAfter(nowOf(remote), expiresInDays)
  await (await openInviteBook(remote, space)).append({ added: { secret: toBase64Url(secret), expiresAt } })
  const link = { serverUrl: space.serverUrl, secret }
  const lists = listNames.slice(0, MAX_LIST_NAMES)
  const preview = { invite: { id: space.id, space: space.name, from: inviterName, lists, expiresAt } }
  const invite = await describeInvite(space.id, link, expiresAt)
  try {
    await createRemoteInvitation(remote, link, { preview, key: space.key, expiresAt })
  } catch (error) {
    // The relay may have it all the same, when only its answer was lost.
    await revokeInvite(remote, space, invite.id).catch(() => undefined)
    throw error
  }
  return invite
}

export async function forgetInvite(remote: SharingRemote, space: SharedLog, id: string): Promise<void> {
  await (await openInviteBook(remote, space)).append({ revoked: id })
}

export async function withdraw(remote: SharingRemote, invite: Invite): Promise<string[]> {
  const isExpired = Date.parse(invite.expiresAt) <= nowOf(remote).getTime()
  return withdrawInvitation(remote, await parseInviteLink(invite.link), isExpired)
}

export async function findInvite(remote: SharingRemote, space: SharedLog, id: string): Promise<Invite | undefined> {
  return (await listInvites(remote, space)).find((candidate) => candidate.id === id)
}

/** Nobody joins with this link any more. Whoever already took the key keeps it: see turnOffInvite. */
export async function revokeInvite(remote: SharingRemote, space: SharedLog, id: string): Promise<void> {
  const invite = await findInvite(remote, space, id)
  if (!invite) return
  await withdraw(remote, invite)
  await forgetInvite(remote, space, id)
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
