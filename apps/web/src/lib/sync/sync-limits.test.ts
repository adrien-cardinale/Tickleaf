import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { NEVER } from "@tickleaf/core"
import { type Db, tasks } from "@tickleaf/db"
import { eq } from "@tickleaf/db/orm"
import { deriveVault, type Vault } from "../crypto/envelope"
import { generateMasterKey } from "../crypto/master-key"
import { labels } from "../labels"
import { seedUpdateClock } from "../services/clock"
import { createTask, listAllTasks, updateTask } from "../services/tasks"
import { createMemoryDb, directAccess } from "../test-support/memory-db"
import { openTestRelay, readLog, type TestRelay } from "../test-support/sync-relay"
import { type SyncConfig, synchronize } from "./sync-client"
import { decodePayload } from "./sync-payload"
import { PAYLOAD_VERSION } from "./sync-schemas"
import { readSyncSettings, writeSyncSetting } from "./sync-settings"
import { countPendingRows } from "./sync-tables"
import { appendToLog } from "./sync-transport"

const KILOBYTE = 1024
const TIMEOUT_MS = 60_000

let relay: TestRelay
let vault: Vault
let db: Db

beforeEach(async () => {
  seedUpdateClock(null)
  relay = openTestRelay()
  vault = await deriveVault(generateMasterKey())
  db = await createMemoryDb()
})
afterEach(() => {
  seedUpdateClock(null)
  relay.store.close()
})

function configOf(database: Db): SyncConfig {
  return { serverUrl: "https://tickleaf.test", vault, fetch: relay.fetch, access: directAccess(database) }
}

const sync = (database = db) => synchronize(configOf(database))
const send = (payload: unknown) => appendToLog(configOf(db), JSON.stringify(payload), false)
const addTask = (title: string, description = "") => createTask(db, { title, description, due: null, projectId: null })

async function taskOf(id: string, database = db) {
  const [row] = await database.select().from(tasks).where(eq(tasks.id, id))
  return row
}

describe("grosses tâches", () => {
  test(
    "150 tâches de 50 Ko passent, découpées par taille",
    async () => {
      for (let index = 0; index < 150; index += 1) await addTask(`Tâche ${index}`, "é".repeat(25 * KILOBYTE))
      expect((await sync()).pushed).toBe(150)
      expect(await countPendingRows(db)).toBe(0)
      const { entries } = relay.store.read(vault.credentials.userId, 0, 100)
      expect(entries.length).toBeGreaterThan(1)
      const device = await createMemoryDb()
      expect((await sync(device)).pulled).toBe(150)
    },
    TIMEOUT_MS,
  )

  test(
    "une tâche trop grande pour le relais reste seule en attente, et le dit",
    async () => {
      const large = await addTask("Énorme", "x".repeat(6 * KILOBYTE * KILOBYTE))
      await addTask("Normale")
      await expect(sync()).rejects.toThrow(labels.sync.errors.tooLarge(1))
      expect(await countPendingRows(db)).toBe(1)
      const device = await createMemoryDb()
      await sync(device)
      expect((await listAllTasks(device)).map(({ title }) => title)).toEqual(["Normale"])
      await updateTask(db, large.id, { description: "raccourcie" })
      expect((await sync()).pushed).toBe(1)
    },
    TIMEOUT_MS,
  )

  test(
    "une seule tâche de 5 Mo passe",
    async () => {
      await addTask("Longue", "x".repeat(5 * KILOBYTE * KILOBYTE))
      expect((await sync()).pushed).toBe(1)
    },
    TIMEOUT_MS,
  )
})

describe("envois d'une version plus récente", () => {
  const T0 = "2026-01-01T08:00:00.000Z"
  const T1 = "2026-01-02T08:00:00.000Z"
  const NEXT = PAYLOAD_VERSION + 1

  const futureTask = {
    id: "tâche",
    title: "Du futur",
    description: "",
    due: null,
    priority: 2,
    projectId: null,
    position: 0,
    completedAt: null,
    recurrence: { unit: "heure", interval: 2 },
    place: { label: "Maison", latitude: 1, longitude: 2, radius: 100, étage: 3 },
    mood: "joyeuse",
    createdAt: T0,
    updatedAt: T1,
    deletedAt: null,
    clocks: { title: T1, recurrence: T1, mood: T1 },
  }

  test("se lisent quand ils se disent compatibles, sans les parties inconnues", async () => {
    await send({ v: NEXT, compatibleFrom: PAYLOAD_VERSION, tasks: [futureTask], habits: [{ id: "h" }] })
    expect((await sync()).pulled).toBe(1)
    const row = await taskOf("tâche")
    expect(row).toMatchObject({ title: "Du futur", priority: 2, recurrence: null })
    expect(row?.clocks).toMatchObject({ title: T1, recurrence: NEVER })
  })

  test("s'arrêtent clairement sinon", async () => {
    await send({ v: NEXT, compatibleFrom: NEXT, tasks: [futureTask] })
    await expect(sync()).rejects.toThrow(labels.sync.errors.newerVersion(1))
    expect(decodePayload({ v: NEXT, tasks: [] })).toEqual({ kind: "newer" })
  })

  test("modifier la tâche ne renvoie ni n'efface ce que l'on n'a pas compris", async () => {
    await send({ v: NEXT, compatibleFrom: PAYLOAD_VERSION, tasks: [futureTask] })
    await sync()
    await updateTask(db, "tâche", { title: "Renommée" })
    await sync()
    const sent = (await readLog(relay, vault)).at(-1)
    const [row] = (sent?.tasks ?? []) as Record<string, unknown>[]
    expect(row).not.toHaveProperty("mood")
    expect(row).toMatchObject({ title: "Renommée", place: { étage: 3 }, clocks: { recurrence: NEVER } })
  })

  test("interdisent de compacter, puis se relisent après la mise à jour de l'application", async () => {
    await send({ v: NEXT, compatibleFrom: PAYLOAD_VERSION, tasks: [futureTask] })
    await sync()
    await writeSyncSetting(db, "compaction", JSON.stringify({ through: 1, lastIds: {} }))
    await addTask("Autre")
    await sync()
    expect(relay.requests.some(({ method }) => method === "DELETE")).toBe(false)

    await writeSyncSetting(db, "skipped", PAYLOAD_VERSION - 1)
    const asked = relay.requests.length
    await sync()
    expect(relay.requests[asked]?.path).toContain("since=0")
    expect((await readSyncSettings(db)).skipped).toBe(PAYLOAD_VERSION)
  })
})
