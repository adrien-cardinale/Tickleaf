import { describe, expect, test } from "bun:test"
import { clockOf, NEVER } from "@tickleaf/core"
import { type Db, mergedFields, runMigrations, tasks } from "@tickleaf/db"
import { eq, getTableName } from "@tickleaf/db/orm"
import { createApi } from "../../../../server/src/app"
import { openStore } from "../../../../server/src/store"
import { deriveVault, type Vault } from "../crypto/envelope"
import { generateMasterKey } from "../crypto/master-key"
import { updateTask } from "../services/tasks"
import { createMemoryDb, directAccess } from "../test-support/memory-db"
import { columnsOf, insertRow, openVersion091, payloadOf091, type StoredRow } from "../test-support/version-091"
import { applyPayload, legacyClock } from "./sync-apply"
import { synchronize } from "./sync-client"
import type { MergeableRow } from "./sync-merge"
import { payloadSchema } from "./sync-schemas"
import { SYNC_TABLES } from "./sync-tables"

const T0 = "2026-11-01T10:00:00.000Z"
const T1 = "2026-11-02T10:00:00.120Z"
const T2 = "2026-11-03T10:00:00.000Z"
const SEQ = 7

const dates = { created_at: T0, updated_at: T1, sync_version: SEQ }
const ROWS: readonly [string, StoredRow][] = [
  ["projects", { ...dates, id: "p", name: "Maison" }],
  ["sections", { ...dates, id: "s", project_id: "p", name: "Cuisine" }],
  ["tasks", { ...dates, id: "t", title: "Pain", project_id: "p", recurrence: '{"unit":"week","interval":2}' }],
  ["tasks", { ...dates, id: "neuve", title: "Lait", updated_at: T0 }],
  ["favorite_places", { ...dates, id: "f", label: "Gare", latitude: 46.2, longitude: 6.1, radius: 100 }],
]

async function filledVersion091() {
  const old = await openVersion091()
  for (const [table, row] of ROWS) insertRow(old.raw, table, row)
  return old
}

function rowsOf(db: Db, { table }: (typeof SYNC_TABLES)[number]): Promise<MergeableRow[]> {
  return db.select().from(table).orderBy(table.id) as unknown as Promise<MergeableRow[]>
}

describe("les lignes de la 0.9.1", () => {
  test("ont les mêmes horloges, lues dans le journal ou trouvées sur l’appareil", async () => {
    const { db } = await filledVersion091()
    const fromLog = await createMemoryDb()
    await applyPayload(fromLog, payloadSchema.parse(await payloadOf091(db)), SEQ)
    await runMigrations(db)
    for (const entry of SYNC_TABLES) expect(await rowsOf(db, entry)).toEqual(await rowsOf(fromLog, entry))
  })

  test("ne se prononcent sur aucune colonne que la 0.9.1 n’avait pas", async () => {
    const { db } = await filledVersion091()
    const known = new Map<string, string[]>()
    for (const { table } of SYNC_TABLES) known.set(getTableName(table), await columnsOf(db, getTableName(table)))
    await runMigrations(db)
    let added = 0
    for (const entry of SYNC_TABLES) {
      const columns = known.get(getTableName(entry.table)) ?? []
      const rows = await rowsOf(db, entry)
      expect(rows.length > 0).toBe(columns.length > 0)
      for (const row of rows) {
        const silent = mergedFields(entry.table).filter(({ field }) => clockOf(row, field) === NEVER)
        const missing = mergedFields(entry.table).filter(({ column }) => !columns.includes(column))
        expect([entry.name, silent]).toEqual([entry.name, missing])
        added += missing.length
      }
    }
    expect(added).toBeGreaterThan(0)
  })
})

describe("un appareil resté en 0.9.1", () => {
  const links = [{ url: "https://exemple.test", title: "Recette", app: "web" }]

  async function openRelay() {
    const vault = await deriveVault(generateMasterKey())
    const api = createApi({ store: openStore(":memory:") })
    const fetch = async (url: string, init: RequestInit) => api.request(url, init)
    const sync = (db: Db) => synchronize({ serverUrl: "", vault, fetch, access: directAccess(db) })
    return { vault, sync, send: (payload: object) => push(api, vault, payload) }
  }

  async function push(api: ReturnType<typeof createApi>, vault: Vault, payload: object): Promise<void> {
    const { userId, secret } = vault.credentials
    const headers = { Authorization: `Bearer ${userId}.${secret}`, "Content-Type": "application/json" }
    const body = JSON.stringify({ data: await vault.encryptText(JSON.stringify(payload)) })
    expect((await api.request("/api/log", { method: "POST", headers, body })).status).toBe(201)
  }

  test("n’efface pas, en passant à la nouvelle version, les étiquettes et les liens mis ailleurs", async () => {
    const { sync, send } = await openRelay()
    const phone = await filledVersion091()
    await send(await payloadOf091(phone.db))
    const laptop = await createMemoryDb()
    await sync(laptop)
    await updateTask(laptop, "t", { labels: ["courses"], links })
    await sync(laptop)
    // Changed on the phone after that, still with 0.9.1.
    phone.raw.run("update tasks set title = 'Pain complet', updated_at = ?, sync_version = null where id = 't'", [
      "2099-01-01T00:00:00.000Z",
    ])
    await runMigrations(phone.db)
    for (const db of [phone.db, laptop, phone.db]) await sync(db)
    for (const db of [phone.db, laptop]) {
      const [task] = await db.select().from(tasks).where(eq(tasks.id, "t"))
      expect(task).toMatchObject({ title: "Pain complet", labels: ["courses"], links })
    }
  })

  test("voit gagner la même écriture que nous quand deux tombent au même instant", async () => {
    for (const titles of [
      ["Abricots", "Zestes"],
      ["Zestes", "Abricots"],
    ]) {
      const { sync, send } = await openRelay()
      const entryOf = async (title: string) => {
        const { raw, db } = await openVersion091()
        insertRow(raw, "tasks", { id: "t", title, created_at: T0, updated_at: T2 })
        return payloadOf091(db)
      }
      for (const title of titles) await send(await entryOf(title))
      const device = await createMemoryDb()
      await sync(device)
      expect((await device.select().from(tasks))[0]?.title).toBe(titles[1] as string)
    }
  })
})

test("la place dans le journal ne déplace jamais l’instant d’une horloge", () => {
  for (const seq of [0, 1, 123_456, 999_999, 5_000_000]) {
    for (let ms = 0; ms < 1000; ms += 1) {
      const instant = new Date(Date.UTC(2026, 10, 3, 10, 5, 7, ms))
      expect(Date.parse(legacyClock(instant.toISOString(), seq))).toBe(instant.getTime())
    }
  }
})
