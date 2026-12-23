import type { ImportState } from "@/lib/import-session/import-session"
import type { PhoneName, Snapshot } from "../shared/world"
import type { Arrival } from "./arrivals"

/** What the page knows of the two phones at a given moment. */
export type Story = {
  started: Record<PhoneName, boolean>
  phones: Record<PhoneName, Snapshot>
  importing: ImportState
  /** Léa has sent the link. */
  isSent: boolean
  /** How many tasks each one had in the lists that are now shared, before they became one. */
  before: { lea: number; marc: number } | null
  latest: Arrival | null
}

export const CLOSED: Snapshot = { isOpen: false, path: "/", lists: [], tasks: [], copies: [], people: 0 }

export function newStory(): Story {
  return {
    started: { lea: false, marc: false },
    phones: { lea: CLOSED, marc: CLOSED },
    importing: { step: "idle", error: null },
    isSent: false,
    before: null,
    latest: null,
  }
}

/** Tasks of the shared lists, without their steps. */
export function countShared({ tasks }: Snapshot): number {
  return tasks.filter(({ spaceId, isStep }) => spaceId !== null && !isStep).length
}

/** Tasks that someone has in their own copy of the shared lists. */
export function countCopied({ tasks, lists, copies }: Snapshot): number {
  const own = new Set(
    lists.filter(({ name, spaceId }) => spaceId === null && copies.includes(name)).map(({ id }) => id),
  )
  return tasks.filter(({ listId, isStep }) => !isStep && listId !== null && own.has(listId)).length
}

export function isSharing({ lists }: Snapshot): boolean {
  return lists.some(({ spaceId }) => spaceId !== null)
}

/** Everyone is in the group and nobody has a second copy left. */
export function isTogether({ phones: { lea, marc } }: Story): boolean {
  return isSharing(lea) && isSharing(marc) && marc.copies.length === 0
}

/** The shared list that is on the screen of a phone. */
export function openSharedList({ lists, path }: Snapshot): string | null {
  return lists.find(({ id, spaceId }) => spaceId !== null && path.includes(id))?.name ?? null
}
