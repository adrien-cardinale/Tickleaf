import { idbGet, idbKeys, idbWrite } from "./idb"
import type { Persistence } from "./persistence"

// Up to 0.9.1, the app opens whatever it finds under its own entry, and knows nothing of what came after it. The
// database therefore lives under another entry. That of the older versions stays as they left it: they can still open
// it, and an upgrade cut short starts again from it. What they write there later is found by comparing it with the
// copy of what was already taken from it.
const CURRENT = "database-v2:"
const OLDER = "database:"
const TAKEN = "database-taken:"

export type DatabaseCopies = Record<"current" | "older" | "taken", Uint8Array | null>

/** The entry of the versions up to 0.9.1. */
export function olderDatabaseEntry(accountId: string): string {
  return `${OLDER}${accountId}`
}

export async function readDatabaseCopies(accountId: string): Promise<DatabaseCopies> {
  return {
    current: await idbGet(`${CURRENT}${accountId}`),
    older: await idbGet(`${OLDER}${accountId}`),
    taken: await idbGet(`${TAKEN}${accountId}`),
  }
}

function isSame(left: Uint8Array, right: Uint8Array | null): boolean {
  return right !== null && left.length === right.length && left.every((byte, index) => byte === right[index])
}

/** What an older version left and that is not taken yet. Its saves are encrypted anew: each one changes every byte. */
export function untakenCopy({ older, taken }: DatabaseCopies): Uint8Array | null {
  return older === null || isSame(older, taken) ? null : older
}

export type CurrentPersistence = Persistence & {
  /** Notes with the next save, in the same transaction, that the current database holds what this copy says. */
  noteTaken(copy: Uint8Array): void
}

export function currentPersistence(accountId: string): CurrentPersistence {
  let noted: Uint8Array | null = null
  return {
    noteTaken: (copy) => {
      noted = copy
    },
    load: () => idbGet(`${CURRENT}${accountId}`),
    save: async (bytes) => {
      const changes = new Map([[`${CURRENT}${accountId}`, bytes]])
      if (noted) changes.set(`${TAKEN}${accountId}`, noted)
      await idbWrite(changes)
      noted = null
    },
    remove: () => eraseDatabaseCopies([accountId]),
  }
}

export function eraseDatabaseCopies(accountIds: readonly string[]): Promise<void> {
  const entries = accountIds.flatMap((id) => [CURRENT, OLDER, TAKEN].map((prefix) => [`${prefix}${id}`, null] as const))
  return idbWrite(new Map(entries))
}

/** The accounts that have a database in the entries that the older versions do not know. */
export async function accountsWithDatabase(): Promise<string[]> {
  const prefixes = [CURRENT, TAKEN]
  const ids = (await idbKeys()).flatMap((key) =>
    prefixes.filter((prefix) => key.startsWith(prefix)).map((prefix) => key.slice(prefix.length)),
  )
  return [...new Set(ids)]
}
