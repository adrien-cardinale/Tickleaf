import type { QueryClient } from "@tanstack/react-query"
import type { Space } from "@tickleaf/core"
import type { SpaceRow } from "@tickleaf/db"
import { labels } from "@/lib/labels"
import { runDb, settleLocalWrite } from "@/lib/queries"
import { listProjects } from "@/lib/services/projects"
import {
  acceptInvite,
  answerLeftSpace,
  createInvite,
  createSpace,
  getSpace,
  type Invite,
  leaveSpace,
  listMembers,
  removeMember,
  shareProject,
  stopSharingProject,
  turnOffInvite,
} from "@/lib/sharing"
import { sharingRemote, syncSpaceNow } from "@/lib/sync/sync-store"
import { recordMovedList } from "./moved-lists"

export type GroupChoice = { id: string } | { name: string; memberName: string; serverUrl: string }

async function requireGroup(id: string): Promise<SpaceRow> {
  const space = await runDb((db) => getSpace(db, id))
  if (!space) throw new Error(labels.sharing.errors.spaceNotFound)
  return space
}

/** Joins, then waits for the lists. Without a connection halfway, they arrive with the next synchronization. */
export async function joinGroup(queryClient: QueryClient, link: string, memberName: string): Promise<SpaceRow> {
  const space = await acceptInvite(runDb, await sharingRemote(), link, memberName)
  await syncSpaceNow(space.id)
  await settleLocalWrite(queryClient)
  return space
}

async function openGroup(choice: GroupChoice): Promise<Space> {
  if ("id" in choice) return requireGroup(choice.id)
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

/** What the group shares is sent first: whoever opens the link finds the lists there. */
export async function inviteToGroup(spaceId: string, expiresInDays?: number): Promise<Invite> {
  const space = await requireGroup(spaceId)
  const sent = await syncSpaceNow(spaceId)
  if (!sent.ok) throw new Error(sent.message)
  const [members, projects] = await runDb(
    async (db) => [await listMembers(db, spaceId), await listProjects(db)] as const,
  )
  const inviterName = members.find(({ id }) => id === space.memberId)?.name ?? ""
  const listNames = projects
    .filter((project) => project.spaceId === spaceId && project.parentId === null)
    .map(({ name }) => name)
  return createInvite(await sharingRemote(), space, { inviterName, expiresInDays, listNames })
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
