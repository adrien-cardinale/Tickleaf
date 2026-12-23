import { queryOptions, skipToken, useQuery } from "@tanstack/react-query"
import { useMemo } from "react"
import { queryKeys, runDb, useAllMembers, useProjects, useSpaces } from "@/lib/queries"
import { findOwnCopies, isGone, listInvites, listSpaces } from "@/lib/sharing"
import { sharingRemote } from "@/lib/sync/sync-store"

export const invitesQueryKey = (spaceId: string) => ["invites", spaceId] as const

/** My links to a group that still work, the last one first. They are read from the relay. */
export function invitesQuery(spaceId: string) {
  return queryOptions({
    queryKey: invitesQueryKey(spaceId),
    queryFn: async () => {
      const space = (await runDb(listSpaces)).find(({ id }) => id === spaceId)
      if (!space) return []
      const invites = await listInvites(await sharingRemote(), space)
      const now = new Date().toISOString()
      return invites.filter(({ expiresAt }) => expiresAt > now).reverse()
    },
    staleTime: 0,
  })
}

/** True when the shared log no longer exists on the relay: nothing arrives any more. */
export function useIsGroupGone(spaceId: string | null): boolean {
  const { data = false } = useQuery({
    queryKey: [...queryKeys.spaces, "gone", spaceId],
    queryFn: spaceId === null ? skipToken : () => runDb((db) => isGone(db, spaceId)),
  })
  return data
}

// Comparing lists reads every task, so it is done again only when a list appears, disappears or changes hands.
export function useOwnCopies() {
  const { data: projects = [] } = useProjects()
  const lists = useMemo(
    () => projects.map(({ id, spaceId, source }) => `${id}/${spaceId ?? ""}/${source?.importedAt ?? ""}`).sort(),
    [projects],
  )
  const comparable =
    projects.some(({ spaceId }) => spaceId !== null) && projects.some(({ spaceId }) => spaceId === null)
  return useQuery({
    queryKey: ["own-copies", lists],
    queryFn: () => (comparable ? runDb(findOwnCopies) : []),
    placeholderData: (previous) => previous,
  })
}

/** The name I gave to the last group I joined or made, to offer again. */
export function useMyName(): string {
  const { data: spaces = [] } = useSpaces()
  const { data: members = [] } = useAllMembers()
  const mine = new Set(spaces.map(({ memberId }) => memberId))
  return members.filter(({ id }) => mine.has(id)).at(-1)?.name ?? ""
}
