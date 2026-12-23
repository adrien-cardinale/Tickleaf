import { expect, test } from "bun:test"
import { attachments, type Db, projects, tasks } from "@tickleaf/db"
import { isNull } from "@tickleaf/db/orm"
import { createApi } from "../../../../server/src/app"
import { openStore } from "../../../../server/src/store"
import { deriveVault } from "../crypto/envelope"
import { generateMasterKey } from "../crypto/master-key"
import { createMemoryFileStore } from "../files"
import { seedUpdateClock } from "../services/clock"
import { synchronize } from "../sync/sync-client"
import { createMemoryDb, directAccess } from "../test-support/memory-db"
import { createFakeGraph, createFamily } from "./fake-graph"
import { importMicrosoftAccount } from "./index"

async function livingCounts(db: Db) {
  const count = async (table: typeof projects | typeof tasks | typeof attachments) =>
    (await db.select().from(table).where(isNull(table.deletedAt))).length
  return [await count(projects), await count(tasks), await count(attachments)]
}

test("deux appareils qui importent chacun de leur côté finissent avec une seule copie", async () => {
  seedUpdateClock(null)
  const store = openStore(":memory:")
  const api = createApi({ store })
  const vault = await deriveVault(generateMasterKey())
  const graph = createFakeGraph(createFamily({ language: "fr" }))
  const devices = [await createMemoryDb(), await createMemoryDb()]
  const sync = (db: Db) =>
    synchronize({
      serverUrl: "https://relais.test",
      vault,
      fetch: async (url, init) => api.request(url, init),
      access: directAccess(db),
    })
  const importInto = (db: Db) =>
    importMicrosoftAccount({
      graphUrl: graph.url,
      fetch: graph.fetch,
      getAccessToken: graph.tokensFor("anna"),
      access: directAccess(db),
      files: createMemoryFileStore(),
    })
  for (const db of devices) await importInto(db)
  for (const db of [...devices, ...devices]) await sync(db)
  const expected = [3, 13, 1]
  for (const db of devices) expect(await livingCounts(db)).toEqual(expected)
  expect((await importInto(devices[1] as Db)).tasks).toMatchObject({ created: 0, updated: 0 })
  store.close()
  seedUpdateClock(null)
})
