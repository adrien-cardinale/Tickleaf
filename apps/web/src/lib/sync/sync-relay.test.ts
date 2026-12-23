import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { type Db, tasks } from "@tickleaf/db"
import { eq } from "@tickleaf/db/orm"
import { createApi } from "../../../../server/src/app"
import { openStore, type Store, type StoreOptions } from "../../../../server/src/store"
import { deriveVault, type Vault } from "../crypto/envelope"
import { generateMasterKey } from "../crypto/master-key"
import { labels } from "../labels"
import { seedUpdateClock } from "../services/clock"
import { createTask, deleteTask, listAllTasks, updateTask } from "../services/tasks"
import { createMemoryDb, directAccess } from "../test-support/memory-db"
import { type FetchLike, SyncError, synchronize } from "./sync-client"
import { restartFromLog } from "./sync-log-identity"
import { createSyncRunner } from "./sync-runner"
import { clearSyncSetting, readSyncSettings, writeSyncSetting } from "./sync-settings"
import { countPendingRows } from "./sync-tables"

const SERVER_URL = "https://tickleaf.test"
const SMALL_QUOTA = 20_000
const LONG_DESCRIPTION = "x".repeat(3_000)

type Relay = { store: Store; fetch: FetchLike }
type SyncOptions = { fetch?: FetchLike; pushBatchSize?: number; signal?: AbortSignal }

const openedStores: Store[] = []

function openRelay(options: StoreOptions = {}): Relay {
  const store = openStore(":memory:", options)
  openedStores.push(store)
  const api = createApi({ store })
  return { store, fetch: async (url, init) => api.request(url, init) }
}

let vault: Vault
let relay: Relay
let deviceA: Db
let deviceB: Db

beforeEach(async () => {
  seedUpdateClock(null)
  vault = await deriveVault(generateMasterKey())
  relay = openRelay()
  deviceA = await createMemoryDb()
  deviceB = await createMemoryDb()
})

afterEach(() => {
  seedUpdateClock(null)
  for (const store of openedStores.splice(0)) store.close()
})

function sync(db: Db, { fetch = relay.fetch, ...options }: SyncOptions = {}) {
  return synchronize({ serverUrl: SERVER_URL, vault, fetch, access: directAccess(db), ...options })
}

function addTask(db: Db, title: string, description = "") {
  return createTask(db, { title, description, due: null, projectId: null })
}

async function titlesOf(db: Db): Promise<string[]> {
  return (await listAllTasks(db)).map((task) => task.title).sort()
}

async function titlesOnNewDevice(): Promise<string[]> {
  const device = await createMemoryDb()
  await sync(device)
  return titlesOf(device)
}

function remoteStatus() {
  return relay.store.status(vault.credentials.userId)
}

function isSnapshotPost(init: RequestInit): boolean {
  return init.method === "POST" && String(init.body).includes('"snapshot":true')
}

function isLogDeletion(url: string, init: RequestInit): boolean {
  return init.method === "DELETE" && url.includes("/api/log?through=")
}

describe("relais réinitialisé", () => {
  test("renvoie toutes les lignes à un relais vidé, une seule fois", async () => {
    await addTask(deviceA, "Un")
    await addTask(deviceA, "Deux")
    await sync(deviceA)

    relay = openRelay()
    expect((await sync(deviceA)).pushed).toBe(2)
    expect((await sync(deviceA)).pushed).toBe(0)
    expect(await titlesOnNewDevice()).toEqual(["Deux", "Un"])
  })

  test("fusionne avec un nouveau journal déjà rempli par un autre appareil", async () => {
    await addTask(deviceA, "Un")
    await addTask(deviceA, "Deux")
    await sync(deviceA)

    relay = openRelay()
    await addTask(deviceB, "Trois")
    await sync(deviceB)
    await sync(deviceA)
    await sync(deviceB)
    expect(await titlesOf(deviceA)).toEqual(["Deux", "Trois", "Un"])
    expect(await titlesOf(deviceB)).toEqual(["Deux", "Trois", "Un"])
  })

  test("repart de zéro quand le curseur dépasse la fin du même journal", async () => {
    await addTask(deviceA, "Un")
    await sync(deviceA)
    await addTask(deviceB, "Deux")
    await sync(deviceB)
    await writeSyncSetting(deviceA, "cursor", 500)

    const report = await sync(deviceA)
    expect(report.cursor).toBe(remoteStatus().lastSeq)
    expect(await titlesOf(deviceA)).toEqual(["Deux", "Un"])
  })

  test("adopte l'identifiant du journal sans rien renvoyer", async () => {
    await addTask(deviceA, "Un")
    await sync(deviceA)
    await clearSyncSetting(deviceA, "logId")

    expect(await sync(deviceA)).toMatchObject({ pulled: 0, pushed: 0 })
    expect((await readSyncSettings(deviceA)).logId).toBe(remoteStatus().logId)
  })

  test("envoie les lignes déjà tamponnées à un compte inconnu", async () => {
    const task = await addTask(deviceA, "Un")
    await deviceA.update(tasks).set({ syncVersion: 12 }).where(eq(tasks.id, task.id))

    expect((await sync(deviceA)).pushed).toBe(1)
    expect(await titlesOnNewDevice()).toEqual(["Un"])
  })

  test("reprend tout quand le journal change entre la lecture et l'envoi", async () => {
    await addTask(deviceA, "Un")
    await sync(deviceA)
    await addTask(deviceA, "Deux")

    let replaced = false
    const replacingFetch: FetchLike = (url, init) => {
      if (init.method === "POST" && !replaced) {
        replaced = true
        relay = openRelay()
      }
      return relay.fetch(url, init)
    }
    await sync(deviceA, { fetch: replacingFetch })
    expect(await countPendingRows(deviceA)).toBe(0)
    expect(await titlesOnNewDevice()).toEqual(["Deux", "Un"])
  })

  test("ne renvoie rien à un compte supprimé du relais", async () => {
    await addTask(deviceA, "Un")
    await sync(deviceA)
    relay.store.deleteUser(vault.credentials.userId)

    const failure = await sync(deviceA).catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(SyncError)
    expect((failure as SyncError).message).toBe(labels.sync.errors.accountDeleted)
    expect(remoteStatus().lastSeq).toBe(0)
    expect(await countPendingRows(deviceA)).toBe(0)
  })
})

describe("horloges décalées", () => {
  test("une modification faite après coup gagne malgré une horloge en retard", async () => {
    const task = await addTask(deviceA, "Version de A")
    const aheadOfTime = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString()
    await deviceA.update(tasks).set({ updatedAt: aheadOfTime }).where(eq(tasks.id, task.id))
    await sync(deviceA)
    await sync(deviceB)

    await updateTask(deviceB, task.id, { title: "Version de B" })
    await sync(deviceB)
    await sync(deviceA)
    expect(await titlesOf(deviceA)).toEqual(["Version de B"])
    expect(await titlesOf(deviceB)).toEqual(["Version de B"])
  })
})

async function fillPastHalfQuota(db: Db): Promise<string> {
  const task = await addTask(db, "Version 0")
  for (let version = 1; remoteStatus().usedBytes <= SMALL_QUOTA / 2; version += 1) {
    await updateTask(db, task.id, { title: `Version ${version}` })
    await sync(db)
  }
  return task.id
}

describe("compactage du journal", () => {
  beforeEach(() => {
    relay = openRelay({ maxUserBytes: SMALL_QUOTA })
  })

  test("réduit le journal sans rien perdre pour un nouvel appareil ni pour un appareil en retard", async () => {
    await addTask(deviceA, "Gardée")
    const deleted = await addTask(deviceA, "Supprimée")
    await sync(deviceA)
    await sync(deviceB)
    await deleteTask(deviceA, deleted.id)
    const id = await fillPastHalfQuota(deviceA)
    await updateTask(deviceA, id, { title: "Finale" })
    await sync(deviceA)

    expect(remoteStatus().usedBytes).toBeLessThan(SMALL_QUOTA / 4)
    expect(await titlesOnNewDevice()).toEqual(["Finale", "Gardée"])
    await sync(deviceB)
    expect(await titlesOf(deviceB)).toEqual(["Finale", "Gardée"])
  })

  test("ne compacte pas quand les données vivantes occupent déjà la place", async () => {
    for (const title of ["Un", "Deux", "Trois"]) await addTask(deviceA, title, LONG_DESCRIPTION)
    await sync(deviceA)
    const { lastSeq, usedBytes } = remoteStatus()
    expect(usedBytes).toBeGreaterThan(SMALL_QUOTA / 2)
    await sync(deviceA)
    expect(remoteStatus().lastSeq).toBe(lastSeq)
  })

  test("libère de la place quand l'envoi dépasse le quota", async () => {
    const created = []
    for (const title of ["Un", "Deux", "Trois"]) created.push(await addTask(deviceA, title, LONG_DESCRIPTION))
    await sync(deviceA)
    for (const task of created) await updateTask(deviceA, task.id, { title: `${task.title} bis` })

    await sync(deviceA)
    expect(await countPendingRows(deviceA)).toBe(0)
    expect(remoteStatus().usedBytes).toBeLessThan(SMALL_QUOTA)
    expect(await titlesOnNewDevice()).toEqual(["Deux bis", "Trois bis", "Un bis"])
  })

  test("reprend un compactage interrompu sans renvoyer les lots acceptés", async () => {
    await addTask(deviceA, "Gardée")
    await fillPastHalfQuota(deviceA)
    let snapshotPosts = 0
    const cutAfterFirstBatch: FetchLike = (url, init) => {
      if (isSnapshotPost(init)) snapshotPosts += 1
      if (snapshotPosts > 1) return Promise.reject(new Error("coupure"))
      return relay.fetch(url, init)
    }
    await sync(deviceA, { fetch: cutAfterFirstBatch, pushBatchSize: 1 })
    expect((await readSyncSettings(deviceA)).compaction).not.toBeNull()
    const titles = await titlesOf(deviceA)
    expect(await titlesOnNewDevice()).toEqual(titles)

    let resumedPosts = 0
    const countingFetch: FetchLike = (url, init) => {
      if (isSnapshotPost(init)) resumedPosts += 1
      return relay.fetch(url, init)
    }
    await sync(deviceA, { fetch: countingFetch, pushBatchSize: 1 })
    expect(resumedPosts).toBe(1)
    expect((await readSyncSettings(deviceA)).compaction).toBeNull()
    expect(await titlesOnNewDevice()).toEqual(titles)
  })

  test("garde en attente une ligne modifiée pendant le compactage", async () => {
    const id = await fillPastHalfQuota(deviceA)
    let edited = false
    const editingFetch: FetchLike = async (url, init) => {
      if (isSnapshotPost(init) && !edited) {
        edited = true
        await updateTask(deviceA, id, { title: "Modifiée pendant" })
      }
      return relay.fetch(url, init)
    }
    await sync(deviceA, { fetch: editingFetch })
    expect(edited).toBe(true)
    expect(await countPendingRows(deviceA)).toBe(1)
    await sync(deviceA)
    expect(await titlesOnNewDevice()).toEqual(["Modifiée pendant"])
  })

  test("deux appareils compactent en même temps sans rien perdre", async () => {
    await fillPastHalfQuota(deviceA)
    await sync(deviceB, { fetch: (url, init) => (isSnapshotPost(init) ? Promise.reject() : relay.fetch(url, init)) })
    await addTask(deviceB, "Ajout de B")

    let crossed = false
    const crossingFetch: FetchLike = async (url, init) => {
      if (isLogDeletion(url, init) && !crossed) {
        crossed = true
        await sync(deviceB)
      }
      return relay.fetch(url, init)
    }
    await sync(deviceA, { fetch: crossingFetch })
    expect(crossed).toBe(true)
    await sync(deviceA)
    await sync(deviceB)
    const titles = await titlesOnNewDevice()
    expect(titles).toContain("Ajout de B")
    expect(await titlesOf(deviceA)).toEqual(titles)
    expect(await titlesOf(deviceB)).toEqual(titles)
  })
})

describe("changement de relais pendant une synchronisation", () => {
  test("attend la fin de l'ancienne puis repart sur le nouveau relais", async () => {
    await addTask(deviceA, "Un")
    await addTask(deviceA, "Deux")
    const oldRelay = relay
    const newRelay = openRelay()
    const runner = createSyncRunner<unknown>()
    const oldAnswer = Promise.withResolvers<void>()
    const oldRequest = Promise.withResolvers<void>()
    const slowFetch: FetchLike = async (url, init) => {
      const response = await oldRelay.fetch(url, init)
      if (init.method === "POST") {
        oldRequest.resolve()
        await oldAnswer.promise
      }
      return response
    }

    const oldRun = runner.joinOrStart((signal) => sync(deviceA, { fetch: slowFetch, signal })).catch(() => undefined)
    await oldRequest.promise
    const newRun = runner.replace(async (signal) => {
      await deviceA.transaction((tx) => restartFromLog(tx, null))
      return sync(deviceA, { fetch: newRelay.fetch, signal })
    })
    expect(runner.joinOrStart(async () => "ignorée")).toBe(newRun)
    oldAnswer.resolve()
    await oldRun
    await newRun

    relay = newRelay
    expect((await readSyncSettings(deviceA)).logId).toBe(remoteStatus().logId)
    expect(await titlesOnNewDevice()).toEqual(["Deux", "Un"])
  })
})
