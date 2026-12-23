import { createApi } from "../../../server/src/app"
import { openStore } from "../../../server/src/store"
import { Database, loadSqlite } from "../node/bun-sqlite"
import { addBunGlobals } from "../node/globals"
import { RELAY_ORIGIN, type RelayAnswer, type RelayRequest } from "../shared/world"

export type RelayContent = {
  /** Accounts and groups: the relay cannot tell one from the other. */
  logs: number
  messages: number
  files: number
  bytes: number
  /** The latest message, exactly as it is stored. */
  latest: string
  /** How many of these texts appear in what the relay stores. */
  found: number
}

export type Relay = {
  answer(request: RelayRequest): Promise<RelayAnswer>
  look(texts: readonly string[]): RelayContent
}

function decode(base64: string): string {
  return new TextDecoder().decode(Uint8Array.from(atob(base64), (character) => character.charCodeAt(0)))
}

function lookInto(database: Database, texts: readonly string[]): RelayContent {
  const messages = database.query("select user_id, data from log order by created_at, seq").all()
  const chunks = database.query("select data from file_chunks").all()
  const users = database.query("select id from users").all()
  const stored = messages.map(({ data }) => String(data))
  const readable = [
    ...stored.map(decode),
    ...chunks.map(({ data }) => (data instanceof Uint8Array ? new TextDecoder().decode(data) : "")),
  ].join("\n")
  const fileBytes = chunks.reduce((total, { data }) => total + (data instanceof Uint8Array ? data.length : 0), 0)
  return {
    logs: users.length,
    messages: stored.length,
    files: chunks.length,
    bytes: stored.reduce((total, { length }) => total + length, fileBytes),
    latest: stored.at(-1) ?? "",
    found: texts.filter((text) => readable.includes(text)).length,
  }
}

/** The relay of apps/server, whole, on a database in memory. Only Bun's SQLite is replaced by SQLite for browsers. */
export async function startRelay(): Promise<Relay> {
  await loadSqlite()
  addBunGlobals()
  const api = createApi({ store: openStore(":memory:") })
  const database = Database.latest
  if (!database) throw new Error("The relay has no database")
  return {
    answer: async ({ path, method, headers, body, signal }) => {
      const request = new Request(`${RELAY_ORIGIN}${path}`, { method, headers, body, signal })
      const response = await api.fetch(request)
      return { status: response.status, headers: [...response.headers], body: await response.arrayBuffer() }
    },
    look: (texts) => lookInto(database, texts),
  }
}
