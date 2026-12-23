import type { DbAccess } from "@/lib/sync/sync-transport"
import { findInvite, forgetInvite, withdraw } from "./invites"
import type { SharingRemote } from "./remote-log"
import { refreshSpace, renewKey } from "./renew-key"
import { listMembers, requireSpace } from "./spaces"

async function hasStranger(access: DbAccess, spaceId: string, readers: readonly string[]): Promise<boolean> {
  const present = await access((db) => listMembers(db, spaceId))
  const joined = new Set(present.map(({ joinedWith }) => joinedWith))
  return readers.some((reader) => !joined.has(reader))
}

/**
 * Turns off a link. When someone took the key of the space with it and is not among the members, the key changes too,
 * and with it all the links of the group. Returns whether it did.
 */
export async function turnOffInvite(
  access: DbAccess,
  remote: SharingRemote,
  spaceId: string,
  id: string,
): Promise<boolean> {
  const space = await access((db) => requireSpace(db, spaceId))
  // Whoever joined a moment ago must not pass for a stranger.
  const current = await refreshSpace(access, remote, space.id)
  const invite = await findInvite(remote, space, id)
  if (!invite) return false
  const readers = await withdraw(remote, invite)
  // After a failure here, the link is still listed: turning it off again tells the same readers.
  const isExposed = current.id === space.id && (await hasStranger(access, space.id, readers))
  if (isExposed) await renewKey(access, remote, space.id)
  else await forgetInvite(remote, space, id)
  return isExposed
}
