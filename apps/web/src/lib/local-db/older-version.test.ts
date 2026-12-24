import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test"
import { projects, tasks } from "@tickleaf/db"
import { eq, sql } from "@tickleaf/db/orm"
import { toast } from "sonner"
import type { Database } from "sql.js"
import { withoutAccount } from "../account/account-index"
import { addAndActivateAccount, eraseRemovedAccounts, readAccountIndex, removeAccount } from "../account/accounts"
import { saveStoredIndex } from "../account/index-storage"
import { deriveVault, type Vault } from "../crypto/envelope"
import { clearMasterKey, saveMasterKey } from "../crypto/key-store"
import { generateMasterKey } from "../crypto/master-key"
import { openFileStore } from "../files/idb-file-store"
import { labels } from "../labels"
import { removeProject } from "../services/projects"
import { createTask, deleteTask, listAllTasks, updateTask } from "../services/tasks"
import { createSpace, shareProject } from "../sharing"
import { createMemoryDisk, createMemoryIdb, type MemoryDisk } from "../test-support/memory-idb"
import { insertRow, openVersion091 } from "../test-support/version-091"
import { acquireDatabaseLock } from "./database-lock"
import { idbDelete, idbGet, idbKeys, idbSet } from "./idb"
import { type LocalDatabase, openLocalDb } from "./open-local-db"

const T0 = "2026-11-01T10:00:00.000Z"
const GLOBALS = ["indexedDB", "window", "document", "localStorage"] as const

let disk: MemoryDisk
let masterKey: Uint8Array
let vault: Vault
let id: string
let opened: LocalDatabase | null
const originals = new Map(GLOBALS.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]))
const originalLocks = Object.getOwnPropertyDescriptor(navigator, "locks")
const warned = spyOn(toast, "warning")

/** A page that waited for another tab stays blocked until it is loaded again, or until a lock is refused. */
async function loadPageAgain(): Promise<void> {
  const nothing = () => undefined
  const hold = () => Promise.reject(new Error("refusé"))
  await acquireDatabaseLock("autre", { onLost: nothing, reload: nothing, hold }).catch(nothing)
}

beforeEach(async () => {
  await loadPageAgain()
  disk = createMemoryDisk()
  const page = { addEventListener: () => undefined, location: { reload: () => undefined } }
  const values = {
    indexedDB: createMemoryIdb(disk),
    window: page,
    document: page,
    localStorage: { getItem: () => null },
  }
  for (const name of GLOBALS) Object.defineProperty(globalThis, name, { configurable: true, value: values[name] })
  const locks = { request: (_name: string, hold: () => Promise<void>) => hold() }
  Object.defineProperty(navigator, "locks", { configurable: true, value: locks })
  masterKey = generateMasterKey()
  vault = await deriveVault(masterKey)
  id = vault.credentials.userId
  await saveMasterKey(id, masterKey)
  await addAndActivateAccount({ id, serverUrl: null, seedPending: false })
  opened = null
  warned.mockClear()
})

afterEach(async () => {
  disk.failure = null
  await opened?.erase()
  for (const [name, original] of originals) {
    if (original) Object.defineProperty(globalThis, name, original)
    else Reflect.deleteProperty(globalThis, name)
  }
  if (originalLocks) Object.defineProperty(navigator, "locks", originalLocks)
  else Reflect.deleteProperty(navigator, "locks")
})

/** 0.9.1 opens its entry, does this, and saves under a new nonce, as it always does. */
async function with091(change: (raw: Database) => void): Promise<void> {
  const bytes = await idbGet(`database:${id}`)
  const { raw } = await openVersion091(bytes ? await vault.decrypt(bytes) : undefined)
  const [tags] = raw.exec("select max(tag) from __tickleaf_migrations")
  expect(tags?.values).toEqual([["0012_focus-date"]])
  change(raw)
  await idbSet(`database:${id}`, await vault.encrypt(raw.export()))
  raw.close()
}

async function openNew(): Promise<LocalDatabase> {
  opened = await openLocalDb(id, vault)
  return opened
}

const dates = (updated = T0) => ({ created_at: T0, updated_at: updated, sync_version: 3 })
const later = () => new Date(Date.now() + 1000).toISOString()

function setTask(raw: Database, taskId: string, assignment: string): void {
  raw.run(`update tasks set ${assignment}, updated_at = ?, sync_version = null where id = ?`, [later(), taskId])
}

function addTask(raw: Database, taskId: string, title: string, projectId: string | null = null): void {
  insertRow(raw, "tasks", { ...dates(later()), id: taskId, title, project_id: projectId, sync_version: null })
}

/** A device with one list of two tasks, last used with 0.9.1. */
function used091(): Promise<void> {
  return with091((raw) => {
    insertRow(raw, "projects", { ...dates(), id: "courses", name: "Courses" })
    insertRow(raw, "tasks", { ...dates(), id: "pain", title: "Pain", project_id: "courses" })
    insertRow(raw, "tasks", { ...dates(), id: "lait", title: "Lait", project_id: "courses" })
  })
}

async function titles(): Promise<string[]> {
  const database = opened ?? (await openNew())
  return (await database.run(listAllTasks)).map(({ title }) => title).sort()
}

async function taskOf(taskId: string) {
  const [task] = (await opened?.run((db) => db.select().from(tasks).where(eq(tasks.id, taskId)))) ?? []
  return task
}

describe("passer de la 0.9.1 à cette version", () => {
  test("laisse à la 0.9.1 sa base telle quelle", async () => {
    await used091()
    const before = await idbGet(`database:${id}`)
    const database = await openNew()
    expect(database.isNew).toBe(false)
    expect(await titles()).toEqual(["Lait", "Pain"])
    await database.run((db) => updateTask(db, "pain", { title: "Pain complet", labels: ["magasin"] }))
    await database.flush()
    expect(await idbGet(`database:${id}`)).toEqual(before)
    await with091((raw) =>
      expect(raw.exec("select title from tasks order by id")[0]?.values).toEqual([["Lait"], ["Pain"]]),
    )
  })

  test("interrompu avant la fin, recommence sans rien perdre", async () => {
    await used091()
    disk.failure = "killed"
    void openLocalDb(id, vault)
    await Bun.sleep(100)
    disk.failure = null
    expect((await idbKeys()).filter((key) => key.startsWith("database"))).toEqual([`database:${id}`])
    await with091((raw) => addTask(raw, "sel", "Sel"))
    expect(await titles()).toEqual(["Lait", "Pain", "Sel"])
  })

  test("sans place sur l’appareil, le dit et garde les tâches", async () => {
    await used091()
    disk.failure = "full"
    await expect(openLocalDb(id, vault)).rejects.toHaveProperty("name", "QuotaExceededError")
    disk.failure = null
    expect((await idbKeys()).filter((key) => key.startsWith("database"))).toEqual([`database:${id}`])
    expect(await titles()).toEqual(["Lait", "Pain"])
  })

  test("un compte sans base reste neuf", async () => {
    expect((await openNew()).isNew).toBe(true)
    expect((await openNew()).isNew).toBe(false)
  })
})

describe("revenir après être repassé par la 0.9.1", () => {
  test("ajoute ce qui y a été fait, champ par champ, sans toucher au reste", async () => {
    await used091()
    const database = await openNew()
    await database.run(async (db) => {
      await updateTask(db, "pain", { title: "Pain complet", labels: ["magasin"] })
      await createTask(db, { title: "Farine", due: null, projectId: "courses" })
    })
    await database.flush()
    await with091((raw) => {
      setTask(raw, "pain", "priority = 1")
      setTask(raw, "lait", `deleted_at = '${later()}'`)
      addTask(raw, "sel", "Sel", "courses")
    })
    await openNew()
    expect(await titles()).toEqual(["Farine", "Pain complet", "Sel"])
    expect(await taskOf("pain")).toMatchObject({ priority: 1, labels: ["magasin"], syncVersion: null })
    expect(await taskOf("sel")).toMatchObject({ projectId: "courses", syncVersion: null })
    expect(warned).not.toHaveBeenCalled()
  })

  test("ne reprend chaque changement qu’une fois", async () => {
    await used091()
    await openNew()
    await with091((raw) => setTask(raw, "pain", "title = 'Baguette'"))
    await openNew()
    await opened?.run((db) => updateTask(db, "pain", { title: "Miche" }))
    await openNew()
    await with091(() => undefined)
    await openNew()
    expect(await titles()).toEqual(["Lait", "Miche"])
  })

  test("interrompu avant la fin, les reprend la fois suivante", async () => {
    await used091()
    await (await openNew()).flush()
    await with091((raw) => addTask(raw, "sel", "Sel"))
    disk.failure = "killed"
    void openLocalDb(id, vault)
    await Bun.sleep(100)
    disk.failure = null
    opened = null
    expect(await titles()).toEqual(["Lait", "Pain", "Sel"])
  })

  test("fait revenir une tâche modifiée là-bas et supprimée ici, et le dit", async () => {
    await used091()
    const database = await openNew()
    await database.run((db) => deleteTask(db, "pain"))
    await database.run((db) => deleteTask(db, "lait"))
    await with091((raw) => setTask(raw, "pain", "title = 'Baguette'"))
    await openNew()
    expect(await titles()).toEqual(["Baguette"])
    expect(warned).toHaveBeenCalledTimes(1)
    expect(warned.mock.calls[0]?.[0]).toBe(labels.boot.olderChanges)
  })

  test("garde ce qui a été fait là-bas dans une liste partagée ici entre-temps", async () => {
    await used091()
    const database = await openNew()
    await database.run(async (db) => {
      const space = await createSpace(db, {
        name: "Famille",
        memberName: "Ana",
        serverUrl: "https://a.test",
        masterKey,
      })
      await shareProject(db, "courses", space.id)
    })
    await with091((raw) => {
      setTask(raw, "pain", "title = 'Baguette'")
      addTask(raw, "sel", "Sel", "courses")
    })
    await openNew()
    // The shared list is intact, and the work done on the old one is there as well.
    expect(await titles()).toEqual(["Baguette", "Lait", "Pain", "Sel"])
    const shared = (await opened?.run((db) => db.select().from(projects).where(sql`deleted_at is null`))) ?? []
    expect(shared.map(({ name, spaceId }) => [name, spaceId !== null])).toEqual([["Courses", true]])
    expect(warned).toHaveBeenCalledTimes(1)
  })

  test("un compte créé avec cette version prend ce que la 0.9.1 y a noté", async () => {
    await (await openNew()).run((db) => createTask(db, { title: "Ici", due: null, projectId: null }))
    await openNew()
    await with091((raw) => addTask(raw, "la", "Là-bas"))
    await openNew()
    expect(await titles()).toEqual(["Ici", "Là-bas"])
  })

  test("une ancienne base illisible n’empêche pas d’ouvrir la nouvelle, et reste en place", async () => {
    await used091()
    await openNew()
    const broken = await (await deriveVault(generateMasterKey())).encrypt(new Uint8Array(100))
    await idbSet(`database:${id}`, broken)
    const logged = spyOn(console, "error").mockImplementation(() => undefined)
    await openNew()
    logged.mockRestore()
    expect(await titles()).toEqual(["Lait", "Pain"])
    expect(await idbGet(`database:${id}`)).toEqual(broken)
  })

  describe("quand la copie de ce qui a déjà été pris est abîmée", () => {
    async function damageTaken(): Promise<void> {
      await opened?.flush()
      await idbSet(`database-taken:${id}`, await (await deriveVault(generateMasterKey())).encrypt(new Uint8Array(100)))
    }

    test("prend ce qui a été noté là-bas, sans rien écraser ni faire revenir", async () => {
      await used091()
      await with091((raw) => {
        for (const name of ["beurre", "sucre"]) {
          insertRow(raw, "tasks", { ...dates(), id: name, title: name, project_id: "courses" })
        }
      })
      const database = await openNew()
      await database.run(async (db) => {
        await updateTask(db, "pain", { title: "Pain complet", labels: ["magasin"] })
        await deleteTask(db, "beurre")
      })
      await damageTaken()
      await with091((raw) => {
        // The whole row takes this date there, with the title and the labels from before.
        setTask(raw, "pain", "priority = 1")
        setTask(raw, "beurre", "priority = 1")
        setTask(raw, "lait", "title = 'Lait entier'")
        setTask(raw, "sucre", `deleted_at = '${later()}'`)
        addTask(raw, "sel", "Sel", "courses")
      })
      await openNew()
      expect(await titles()).toEqual(["Lait entier", "Pain complet", "Sel"])
      expect(await taskOf("pain")).toMatchObject({ priority: 1, labels: ["magasin"], syncVersion: null })
      expect(await taskOf("sel")).toMatchObject({ projectId: "courses", syncVersion: null })
      expect(warned).not.toHaveBeenCalled()
    })

    test("reprend ensuite comme d’habitude", async () => {
      await used091()
      await openNew()
      await damageTaken()
      await with091((raw) => setTask(raw, "pain", "title = 'Baguette'"))
      await openNew()
      await with091((raw) => setTask(raw, "pain", "title = 'Miche'"))
      await openNew()
      expect(await titles()).toEqual(["Lait", "Miche"])
    })
  })
})

test("une base ouverte par une version plus récente est refusée clairement, et reste intacte", async () => {
  const database = await openNew()
  await database.run((db) => db.run(sql`insert into __tickleaf_migrations values ('9999_plus-tard', '')`))
  await database.flush()
  const before = await idbGet(`database-v2:${id}`)
  await expect(openLocalDb(id, vault)).rejects.toThrow(labels.boot.newerDatabase)
  expect(await idbGet(`database-v2:${id}`)).toEqual(before)
  opened = null
})

describe("retirer un compte de l’appareil", () => {
  const traces = async () => [...disk.databases.keys(), ...(await idbKeys())].filter((name) => name.includes(id))

  async function usedByBoth(): Promise<LocalDatabase> {
    await used091()
    const database = await openNew()
    await openFileStore(id, vault).put("photo", new Uint8Array([1]))
    expect((await traces()).sort()).toEqual(
      [
        `database-taken:${id}`,
        `database-v2:${id}`,
        `database:${id}`,
        `master-key:${id}`,
        `tickleaf-files:${id}`,
      ].sort(),
    )
    return database
  }

  test("efface toutes les copies", async () => {
    const database = await usedByBoth()
    await database.erase()
    await removeAccount(id)
    expect(await traces()).toEqual([])
  })

  test("efface au démarrage ce que la 0.9.1 laisse en le retirant", async () => {
    await usedByBoth()
    await opened?.flush()
    await clearMasterKey(id)
    await idbDelete(`database:${id}`)
    await saveStoredIndex(withoutAccount(await readAccountIndex(), id))
    await eraseRemovedAccounts()
    expect(await traces()).toEqual([])
  })

  test("ne touche pas aux comptes présents, ni à celui dont la clé est là", async () => {
    await usedByBoth()
    const before = await traces()
    await eraseRemovedAccounts()
    await saveStoredIndex(withoutAccount(await readAccountIndex(), id))
    await eraseRemovedAccounts()
    expect(await traces()).toEqual(before)
  })
})

test("une liste supprimée ici ne revient pas, mais une tâche ajoutée là-bas y reste visible", async () => {
  await used091()
  await (await openNew()).run((db) => removeProject(db, "courses"))
  await with091((raw) => addTask(raw, "sel", "Sel", "courses"))
  await openNew()
  expect(await titles()).toContain("Sel")
  expect(warned).toHaveBeenCalledTimes(1)
})
