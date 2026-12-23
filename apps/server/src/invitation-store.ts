import type { Database } from "bun:sqlite"

export const MAX_INVITATION_SECONDS = 90 * 24 * 60 * 60
// Au-delà, un lecteur vide dit seulement qu'il y en a eu d'autres.
const MAX_READERS = 200
const OTHER_READERS = ""

/** `owner`: hash of the secret that alone can withdraw the invitation. `key` is only given out one reader at a time. */
export type NewInvitation = { owner: string; expiresIn: number; key: string }
export type InvitationState = "open" | "expired" | "deleted"

type InvitationRow = {
  owner_hash: string
  expires_at: string
  key: string | null
  readers: string
  state: InvitationState
}

/**
 * What the relay knows of an invitation besides its log: who may withdraw it, until when it lasts, the key it carries
 * and who took that key. The row outlives the log, to go on saying why the link no longer works.
 */
export function createInvitationStore(db: Database, now: () => Date) {
  const find = db.query<InvitationRow, [string]>(
    "select owner_hash, expires_at, key, readers, state from invitations where id = ?",
  )
  const insert = db.query("insert into invitations (id, owner_hash, expires_at, key) values (?, ?, ?, ?)")
  const listExpired = db.query<{ id: string }, [string]>(
    "select id from invitations where state = 'open' and expires_at <= ?",
  )
  const close = db.query("update invitations set state = ?, key = null where id = ?")
  const writeReaders = db.query("update invitations set readers = ? where id = ?")

  function readersOf(row: InvitationRow): string[] {
    return JSON.parse(row.readers)
  }

  function remember(id: string, row: InvitationRow, reader: string): void {
    const known = readersOf(row)
    const noted = known.length < MAX_READERS ? reader : OTHER_READERS
    if (!known.includes(reader) && !known.includes(noted)) writeReaders.run(JSON.stringify([...known, noted]), id)
  }

  return {
    find: (id: string) => find.get(id),
    create(id: string, { owner, expiresIn, key }: NewInvitation): string {
      const expiresAt = new Date(now().getTime() + expiresIn * 1000).toISOString()
      insert.run(id, owner, expiresAt, key)
      return expiresAt
    },
    /** The open invitations whose time is over: this one, or all of them. */
    expired(id?: string): string[] {
      const time = now().toISOString()
      if (id === undefined) return listExpired.all(time).map((row) => row.id)
      const row = find.get(id)
      return row?.state === "open" && row.expires_at <= time ? [id] : []
    },
    close: (id: string, state: Exclude<InvitationState, "open">) => close.run(state, id),
    takeKey(id: string, reader: string): string | null {
      const row = find.get(id)
      if (!row?.key) return null
      remember(id, row, reader)
      return row.key
    },
    readers(id: string): string[] {
      const row = find.get(id)
      return row ? readersOf(row) : []
    },
  }
}
