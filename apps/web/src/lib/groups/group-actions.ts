import type { QueryClient } from "@tanstack/react-query"
import type { Space } from "@tickleaf/core"
import type { SpaceRow } from "@tickleaf/db"
import { runDb, settleLocalWrite } from "@/lib/queries"
import {
  acceptInvite,
  answerLeftSpace,
  createSpace,
  type Invite,
  leaveSpace,
  removeMember,
  requireSpace,
  shareProject,
  stopSharingProject,
  turnOffInvite,
} from "@/lib/sharing"
import { inviteNow, sharingRemote, syncPersonalNow, syncSpaceNow } from "@/lib/sync/sync-store"
import { invitesQueryKey } from "./group-queries"
import { recordMovedList } from "./moved-lists"

export type GroupChoice = { id: string } | { name: string; memberName: string; serverUrl: string }

/** Joins, then waits for the lists. Without a connection halfway, they arrive with the next synchronization. */
export async function joinGroup(queryClient: QueryClient, link: string, memberName: string): Promise<SpaceRow> {
  const { id } = await acceptInvite(runDb, await sharingRemote(), link, memberName)
  try {
    return await syncSpaceNow(id).catch(() => runDb((db) => requireSpace(db, id)))
  } finally {
    await settleLocalWrite(queryClient)
  }
}

async function openGroup(choice: GroupChoice): Promise<Space> {
  if ("id" in choice) return runDb((db) => requireSpace(db, choice.id))
  const { masterKey } = await sharingRemote()
  return runDb((db) => createSpace(db, { ...choice, masterKey }))
}

/** Shares the lists with one group. Gives back the group and the new ids of the lists. */
export async function shareLists(
  queryClient: QueryClient,
  ids: readonly string[],
  choice: GroupChoice,
): Promise<{ space: Space; listIds: string[] }> {
  try {
    const space = await openGroup(choice)
    const listIds: string[] = []
    for (const id of ids) {
      const { id: sharedId } = await runDb((db) => shareProject(db, id, space.id))
      recordMovedList(id, sharedId)
      listIds.push(sharedId)
    }
    return { space, listIds }
  } finally {
    await settleLocalWrite(queryClient)
  }
}

/** The link goes into the list of those of its own space, which may no longer be the one that was on screen. */
export async function inviteToGroup(
  spaceId: string,
  expiresInDays?: number,
  queryClient?: QueryClient,
): Promise<Invite> {
  const invite = await inviteNow(spaceId, expiresInDays)
  if (queryClient) {
    const queryKey = invitesQueryKey(invite.spaceId)
    await queryClient.cancelQueries({ queryKey })
    queryClient.setQueryData<Invite[]>(queryKey, (known = []) => [
      invite,
      ...known.filter(({ id }) => id !== invite.id),
    ])
  }
  return invite
}

export async function turnOffGroupInvite(queryClient: QueryClient, spaceId: string, inviteId: string): Promise<void> {
  if (await turnOffInvite(runDb, await sharingRemote(), spaceId, inviteId)) await settleLocalWrite(queryClient)
}

export async function stopSharingList(queryClient: QueryClient, id: string): Promise<string> {
  try {
    const { id: ownId } = await runDb((db) => stopSharingProject(db, id))
    recordMovedList(id, ownId)
    return ownId
  } finally {
    await settleLocalWrite(queryClient)
  }
}

/** Throws UnsentChangesError when changes would be lost, unless the person agreed to it. */
export async function leaveGroup(queryClient: QueryClient, spaceId: string, losingChanges = false): Promise<void> {
  await leaveSpace(runDb, await sharingRemote(), spaceId, { losingChanges })
  await settleLocalWrite(queryClient)
  // My other devices should know before they hear of it from the group.
  await syncPersonalNow().catch(() => undefined)
}

/** Makes the lists of a group that I am no longer part of mine alone, or erases them. */
export async function settleLeftGroup(queryClient: QueryClient, id: string, keep: boolean): Promise<void> {
  await runDb((db) => answerLeftSpace(db, id, { keep }))
  await settleLocalWrite(queryClient)
}

export async function removeFromGroup(queryClient: QueryClient, spaceId: string, memberId: string): Promise<void> {
  await removeMember(runDb, await sharingRemote(), spaceId, memberId)
  await settleLocalWrite(queryClient)
}
