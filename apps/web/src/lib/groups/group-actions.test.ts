import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { QueryClient } from "@tanstack/react-query"
import { type Db, spaces } from "@tickleaf/db"
import { setCurrentAccount } from "../account/current-account"
import { setVault } from "../crypto/current-vault"
import { deriveVault, type Vault } from "../crypto/envelope"
import { saveMasterKey } from "../crypto/key-store"
import { generateMasterKey } from "../crypto/master-key"
import { labels } from "../labels"
import { setLocalDatabase } from "../local-db/current-database"
import { createProject, listProjects } from "../services/projects"
import { createTask, listAllTasks } from "../services/tasks"
import { type FetchLike, synchronize } from "../sync/sync-client"
import { createMemoryDb, serialAccess } from "../test-support/memory-db"
import { createMemoryIdb } from "../test-support/memory-idb"
import { SERVER_URL } from "../test-support/space-devices"
import { openTestRelay, type TestRelay } from "../test-support/sync-relay"
import { shareLists } from "./group-actions"

const NEW_GROUP = { name: "Famille", memberName: "Ana", serverUrl: SERVER_URL }

let vault: Vault
let db: Db
let answer: FetchLike
let folder: string
let relay: TestRelay
const original = { fetch: globalThis.fetch, location: globalThis.location, indexedDB: globalThis.indexedDB }

function openRelay(allowSignup: boolean): void {
  if (!allowSignup) relay.store.close()
  relay = openTestRelay({ allowSignup }, join(folder, "relais.db"))
  answer = relay.fetch
}

/** The relay takes no more signups. It knows my account, unless told otherwise. */
async function closeSignups({ knowsMe = true } = {}): Promise<void> {
  if (knowsMe) await syncPersonal(db)
  openRelay(false)
}

/** A relay from before the sponsored logs: it ignores what it does not know. */
function withoutSponsors(fetch: FetchLike): FetchLike {
  return (url, init) => {
    const body = typeof init.body === "string" ? { ...JSON.parse(init.body), sponsor: undefined } : undefined
    return fetch(url, { ...init, body: body && JSON.stringify(body) })
  }
}

function syncPersonal(device: Db) {
  return synchronize({
    serverUrl: SERVER_URL,
    vault,
    fetch: (...args) => answer(...args),
    access: serialAccess(device),
  })
}

async function contentOf(device: Db) {
  return {
    lists: await listProjects(device),
    tasks: await listAllTasks(device),
    spaces: await device.select().from(spaces),
  }
}

beforeEach(async () => {
  Object.assign(globalThis, {
    indexedDB: createMemoryIdb(),
    location: { origin: SERVER_URL },
    fetch: (url: string, init: RequestInit) => answer(url, init),
  })
  folder = mkdtempSync(join(tmpdir(), "tickleaf-groupes-"))
  openRelay(true)
  const masterKey = generateMasterKey()
  vault = await deriveVault(masterKey)
  const { userId } = vault.credentials
  await saveMasterKey(userId, masterKey)
  setCurrentAccount({ id: userId, label: "", createdAt: "", serverUrl: SERVER_URL, seedPending: false })
  setVault(vault)
  db = await createMemoryDb()
  const none = async () => undefined
  setLocalDatabase({ isNew: false, run: serialAccess(db), flush: none, erase: none })
})

afterEach(() => {
  relay.store.close()
  rmSync(folder, { recursive: true })
  Object.assign(globalThis, original)
})

async function oneList(): Promise<string> {
  const list = await createProject(db, "Courses")
  await createTask(db, { title: "Pain", due: null, projectId: list.id })
  return list.id
}

const share = (id: string) => shareLists(new QueryClient(), [id], NEW_GROUP)

describe("partager une liste avec un nouveau groupe", () => {
  test("un relais ancien, fermé aux inscriptions, le refuse sans que rien ne bouge nulle part", async () => {
    const id = await oneList()
    await closeSignups()
    answer = withoutSponsors(relay.fetch)
    const before = await contentOf(db)
    await expect(share(id)).rejects.toThrow(labels.sharing.errors.oldServer)
    expect(await contentOf(db)).toEqual(before)
    await syncPersonal(db)
    const other = await createMemoryDb()
    await syncPersonal(other)
    expect((await listProjects(other)).map(({ name }) => name)).toEqual(["Courses"])
    expect((await listAllTasks(other)).map(({ title }) => title)).toEqual(["Pain"])
  })

  test("un relais fermé qui ne connaît pas mon compte dit qu’il n’en prend plus", async () => {
    const id = await oneList()
    await closeSignups({ knowsMe: false })
    const before = await contentOf(db)
    await expect(share(id)).rejects.toThrow(labels.sync.errors.registrationClosed)
    expect(await contentOf(db)).toEqual(before)
  })

  test("sans connexion, rien ne bouge", async () => {
    const id = await oneList()
    answer = () => Promise.reject(new Error("hors ligne"))
    const before = await contentOf(db)
    await expect(share(id)).rejects.toThrow(labels.sync.errors.network)
    expect(await contentOf(db)).toEqual(before)
  })

  test("un relais à jour ouvre le journal du groupe avant que la liste quitte le mien", async () => {
    const id = await oneList()
    await closeSignups()
    const { space, listIds } = await share(id)
    expect(relay.store.status(space.id).lastSeq).toBe(1)
    expect((await listProjects(db)).map((list) => [list.id, list.spaceId])).toEqual([[listIds[0] as string, space.id]])
    expect((await listAllTasks(db)).map(({ title, spaceId }) => [title, spaceId])).toEqual([["Pain", space.id]])
  })
})
