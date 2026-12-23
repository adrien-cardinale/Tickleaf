import type { SpaceRow } from "@tickleaf/db"
import { labels } from "@/lib/labels"
import { listProjects } from "@/lib/services/projects"
import type { SyncOutcome } from "@/lib/sync/sync-engine"
import type { DbAccess } from "@/lib/sync/sync-transport"
import { createInvite, type Invite, revokeInvite } from "./invites"
import type { SharingRemote } from "./remote-log"
import { listMembers, requireSpace } from "./spaces"

const MAX_ATTEMPTS = 5

type SyncOne = (spaceId: string) => Promise<SyncOutcome>

/**
 * Synchronizes a space until it no longer changes its key. What was known of it before is out of date afterwards:
 * only the row returned counts. Fails when the last exchange did.
 */
export async function syncToLatest(access: DbAccess, sync: SyncOne, spaceId: string): Promise<SpaceRow> {
  let { id } = await access((db) => requireSpace(db, spaceId))
  for (;;) {
    const outcome = await sync(id)
    const current = await access((db) => requireSpace(db, id))
    if (current.id === id) {
      if (!outcome.ok) throw new Error(outcome.message)
      return current
    }
    id = current.id
  }
}

async function inviteNow(
  access: DbAccess,
  remote: SharingRemote,
  space: SpaceRow,
  expiresInDays?: number,
): Promise<Invite> {
  const [members, projects] = await access(
    async (db) => [await listMembers(db, space.id), await listProjects(db)] as const,
  )
  const inviterName = members.find(({ id }) => id === space.memberId)?.name ?? ""
  const listNames = projects
    .filter((project) => project.spaceId === space.id && project.parentId === null)
    .map(({ name }) => name)
  return createInvite(remote, space, { inviterName, expiresInDays, listNames })
}

/**
 * Creates a link to the space under its latest key. What the group shares is sent first: whoever opens the link finds
 * the lists there. When the key changes meanwhile, the link would be dead: another one takes its place.
 */
export async function inviteToSpace(
  access: DbAccess,
  remote: SharingRemote,
  sync: SyncOne,
  spaceId: string,
  expiresInDays?: number,
): Promise<Invite> {
  let space = await syncToLatest(access, sync, spaceId)
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    const invited = space
    const invite = await inviteNow(access, remote, invited, expiresInDays)
    // The link exists: a connection lost now is no reason to hide it.
    space = await syncToLatest(access, sync, invited.id).catch(() => access((db) => requireSpace(db, invited.id)))
    if (space.id === invited.id) return invite
    await revokeInvite(remote, invited, invite.id).catch(() => undefined)
  }
  throw new Error(labels.sharing.errors.busy)
}
