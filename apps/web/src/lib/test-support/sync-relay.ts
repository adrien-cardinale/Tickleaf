import type { Db, SpaceRow } from "@tickleaf/db"
import { spaces } from "@tickleaf/db"
import { createApi } from "../../../../server/src/app"
import { openStore, type Store, type StoreOptions } from "../../../../server/src/store"
import { deriveVault, toBase64, type Vault } from "../crypto/envelope"
import { generateMasterKey } from "../crypto/master-key"
import type { FetchLike } from "../sync/sync-transport"

export type RelayRequest = { method: string; path: string; authorization: string; body: string }
export type TestRelay = { store: Store; fetch: FetchLike; requests: RelayRequest[] }

/** The real relay, in process, keeping a trace of what it was asked. */
export function openTestRelay(options: StoreOptions = {}, path = ":memory:"): TestRelay {
  const store = openStore(path, options)
  const api = createApi({ store })
  const requests: RelayRequest[] = []
  return {
    store,
    requests,
    fetch: async (url, init) => {
      const { pathname, search } = new URL(url)
      const authorization = new Headers(init.headers).get("Authorization") ?? ""
      requests.push({ method: init.method ?? "GET", path: pathname + search, authorization, body: String(init.body) })
      return api.request(url, init)
    },
  }
}

export type TestSpace = { row: typeof spaces.$inferInsert & { id: string }; vault: Vault }

export async function newTestSpace(serverUrl: string, now = new Date().toISOString()): Promise<TestSpace> {
  const key = generateMasterKey()
  const vault = await deriveVault(key)
  const row = {
    id: vault.credentials.userId,
    name: "Famille",
    key: toBase64(key),
    serverUrl,
    memberId: "membre",
    createdAt: now,
    updatedAt: now,
  }
  return { row, vault }
}

export async function joinSpace(db: Db, { row }: TestSpace): Promise<Pick<SpaceRow, "id">> {
  await db.insert(spaces).values(row)
  return { id: row.id }
}

/** Every payload of a log, in clear. */
export async function readLog({ store }: TestRelay, vault: Vault): Promise<Record<string, unknown>[]> {
  const { entries } = store.read(vault.credentials.userId, 0, 10_000)
  return Promise.all(entries.map(async ({ data }) => JSON.parse(await vault.decryptText(data))))
}
