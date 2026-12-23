import { type QueryClient, queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { type Member, subtasksOf, type Task } from "@tickleaf/core"
import type { Db } from "@tickleaf/db"
import { useCallback } from "react"
import { toast } from "sonner"
import { displayedTasks } from "@/lib/displayed-tasks"
import { listAttachments } from "@/lib/files/attachments"
import { labels } from "@/lib/labels"
import { getLocalDatabase } from "@/lib/local-db/current-database"
import { listFavoritePlaces } from "@/lib/services/favorite-places"
import { listMembers } from "@/lib/services/members"
import { listProjects } from "@/lib/services/projects"
import { listSections } from "@/lib/services/sections"
import { listAllTasks } from "@/lib/services/tasks"
import { listLeftSpaces } from "@/lib/sharing/left-spaces"
import { listSpaces } from "@/lib/sharing/spaces"

export const queryKeys = {
  tasks: ["tasks"] as const,
  projects: ["projects"] as const,
  sections: ["sections"] as const,
  favoritePlaces: ["favorite-places"] as const,
  attachments: ["attachments"] as const,
  members: ["members"] as const,
  spaces: ["spaces"] as const,
  leftSpaces: ["left-spaces"] as const,
}

const localWriteListeners = new Set<() => void>()

export function onLocalWrite(listener: () => void): () => void {
  localWriteListeners.add(listener)
  return () => localWriteListeners.delete(listener)
}

function notifyLocalWrite(): void {
  for (const listener of localWriteListeners) listener()
}

export async function invalidateData(queryClient: QueryClient): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: queryKeys.projects }),
    queryClient.invalidateQueries({ queryKey: queryKeys.tasks }),
    queryClient.invalidateQueries({ queryKey: queryKeys.sections }),
    queryClient.invalidateQueries({ queryKey: queryKeys.favoritePlaces }),
    queryClient.invalidateQueries({ queryKey: queryKeys.attachments }),
    queryClient.invalidateQueries({ queryKey: queryKeys.members }),
    queryClient.invalidateQueries({ queryKey: queryKeys.spaces }),
    queryClient.invalidateQueries({ queryKey: queryKeys.leftSpaces }),
  ])
}

export function runDb<Result>(task: (db: Db) => Promise<Result>): Promise<Result> {
  return getLocalDatabase().run(task)
}

export async function settleLocalWrite(queryClient: QueryClient): Promise<void> {
  notifyLocalWrite()
  await invalidateData(queryClient)
}

export async function runLocalWrite<Result>(
  queryClient: QueryClient,
  task: (db: Db) => Promise<Result>,
): Promise<Result> {
  try {
    return await runDb(task)
  } finally {
    await settleLocalWrite(queryClient)
  }
}

export const tasksQuery = queryOptions({
  queryKey: queryKeys.tasks,
  queryFn: () => runDb(listAllTasks),
})

export const projectsQuery = queryOptions({
  queryKey: queryKeys.projects,
  queryFn: () => runDb(listProjects),
})

export const sectionsQuery = queryOptions({
  queryKey: queryKeys.sections,
  queryFn: () => runDb(listSections),
})

export const favoritePlacesQuery = queryOptions({
  queryKey: queryKeys.favoritePlaces,
  queryFn: () => runDb(listFavoritePlaces),
})

export const attachmentsQuery = queryOptions({
  queryKey: queryKeys.attachments,
  queryFn: () => runDb(listAttachments),
})

export const membersQuery = queryOptions({
  queryKey: queryKeys.members,
  queryFn: () => runDb(listMembers),
})

export const spacesQuery = queryOptions({
  queryKey: queryKeys.spaces,
  queryFn: () => runDb(listSpaces),
})

/** Groups that I am no longer part of, whose lists wait for my answer. */
export const leftSpacesQuery = queryOptions({
  queryKey: queryKeys.leftSpaces,
  queryFn: () => runDb(listLeftSpaces),
})

export function useTasks(): { data: Task[] | undefined } {
  const { data: tasks } = useQuery(tasksQuery)
  const { data: projects } = useQuery(projectsQuery)
  return { data: displayedTasks(tasks, projects) }
}

export function useSubtasks(parentId: string) {
  const select = useCallback((tasks: Task[]) => subtasksOf(tasks, parentId), [parentId])
  return useQuery({ ...tasksQuery, select })
}

export function useProjects() {
  return useQuery(projectsQuery)
}

export function useSections() {
  return useQuery(sectionsQuery)
}

export function useFavoritePlaces() {
  return useQuery(favoritePlacesQuery)
}

/** The people who share the space, none for a personal task. */
export function useMembers(spaceId: string | null) {
  const select = useCallback((members: Member[]) => members.filter((member) => member.spaceId === spaceId), [spaceId])
  return useQuery({ ...membersQuery, select })
}

/** The groups I share lists with. */
export function useSpaces() {
  return useQuery(spacesQuery)
}

export function useAllMembers() {
  return useQuery(membersQuery)
}

export function useInvalidateData() {
  const queryClient = useQueryClient()
  return () => invalidateData(queryClient)
}

type DbTask = (db: Db) => Promise<unknown>

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : labels.boot.unexpected
}

export function useDbAction() {
  const queryClient = useQueryClient()
  const mutation = useMutation({
    mutationFn: (task: DbTask) => runDb(task),
    onError: (error) => toast.error(labels.toast.failed, { description: errorMessage(error) }),
    onSettled: () => settleLocalWrite(queryClient),
  })
  const { mutateAsync } = mutation
  return async <Result>(task: (db: Db) => Promise<Result>): Promise<Result | null> => {
    try {
      return (await mutateAsync(task)) as Result
    } catch {
      return null
    }
  }
}
