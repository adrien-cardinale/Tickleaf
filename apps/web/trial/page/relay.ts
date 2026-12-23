import { createApi } from "../../../server/src/app"
import { openStore } from "../../../server/src/store"
import { Database, loadSqlite } from "../node/bun-sqlite"
import { addBunGlobals } from "../node/globals"
import { RELAY_ORIGIN, type RelayAnswer, type RelayRequest } from "../shared/world"

export type RelayContent = {
  /** Accounts and groups: the relay cannot tell one from the other. */
  logs: number
  invitations: number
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

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/

function decode(value: unknown): string {
  if (typeof value !== "string" || value.length % 4 !== 0 || !BASE64.test(value)) return ""
  return new TextDecoder().decode(Uint8Array.from(atob(value), (character) => character.charCodeAt(0)))
}

/** Everything that is stored, as text: messages and keys travel in base64, files as bytes. */
function readAll(database: Database): string {
  const tables = database.query("select name from sqlite_master where type = 'table'").all()
  const values = tables.flatMap(({ name }) => database.query(`select * from ${name}`).all()).flatMap(Object.values)
  return values
    .map((value) => (value instanceof Uint8Array ? new TextDecoder().decode(value) : `${value}\n${decode(value)}`))
    .join("\n")
}

function lookInto(database: Database, texts: readonly string[]): RelayContent {
  const messages = database.query("select user_id, data from log order by created_at, seq").all()
  const chunks = database.query("select data from file_chunks").all()
  const logs = database.query("select id from users where id not in (select id from invitations)").all()
  const invitations = database.query("select id from invitations where state = 'open'").all()
  const stored = messages.map(({ data }) => String(data))
  const readable = readAll(database)
  const fileBytes = chunks.reduce((total, { data }) => total + (data instanceof Uint8Array ? data.length : 0), 0)
  return {
    logs: logs.length,
    invitations: invitations.length,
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
