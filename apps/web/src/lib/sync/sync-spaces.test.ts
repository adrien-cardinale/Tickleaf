import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { attachments, type Db, members, projects, spaces, syncState, taskOverlays, tasks } from "@tickleaf/db"
import { eq } from "@tickleaf/db/orm"
import { deriveVault, type Vault } from "../crypto/envelope"
import { generateMasterKey } from "../crypto/master-key"
import { nowIso, seedUpdateClock, touched } from "../services/clock"
import { createTask, updateTask } from "../services/tasks"
import { isGone, recordCut, rotationOf } from "../sharing/rotation-notice"
import { createMemoryDb, directAccess } from "../test-support/memory-db"
import {
  joinSpace,
  newTestSpace,
  openTestRelay,
  readLog,
  type TestRelay,
  type TestSpace,
} from "../test-support/sync-relay"
import { applyPayload } from "./sync-apply"
import { SyncError } from "./sync-client"
import { restartFromLog } from "./sync-log-identity"
import { decodePayload } from "./sync-payload"
import { readSyncSettings } from "./sync-settings"
import { listActiveSpaces, type SyncBase, synchronizeLog, synchronizeSpace } from "./sync-spaces"
import { countPendingRows } from "./sync-tables"
import { appendToLog, type FetchLike } from "./sync-transport"

const SERVER_URL = "https://tickleaf.test"
const SHA = "0".repeat(64)

let relay: TestRelay
let alice: Vault
let bob: Vault
let space: TestSpace
let aliceDb: Db
let bobDb: Db

beforeEach(async () => {
  seedUpdateClock(null)
  relay = openTestRelay()
  alice = await deriveVault(generateMasterKey())
  bob = await deriveVault(generateMasterKey())
  space = await newTestSpace(SERVER_URL)
  aliceDb = await createMemoryDb()
  bobDb = await createMemoryDb()
  await joinSpace(aliceDb, space)
  await joinSpace(bobDb, space)
})
afterEach(() => {
  seedUpdateClock(null)
  relay.store.close()
})

type BaseOptions = { fetch?: FetchLike; serverUrl?: string } & Partial<SyncBase>

function baseOf(db: Db, vault: Vault, { fetch = relay.fetch, serverUrl = SERVER_URL, ...rest }: BaseOptions = {}) {
  return { access: directAccess(db), fetch, personal: { serverUrl, vault }, ...rest } satisfies SyncBase
}

const personalOf = (db: Db, vault: Vault) => synchronizeLog(baseOf(db, vault), null)
const sharedOf = (db: Db, vault: Vault, options?: BaseOptions) =>
  synchronizeSpace(baseOf(db, vault, options), space.row.id)

async function shareTask(db: Db, title: string, changes: Partial<typeof tasks.$inferInsert> = {}): Promise<string> {
  const id = crypto.randomUUID()
  const now = nowIso()
  await db.insert(tasks).values({ id, title, spaceId: space.row.id, createdAt: now, updatedAt: now, ...changes })
  return id
}

async function readTask(db: Db, id: string) {
  const [row] = await db.select().from(tasks).where(eq(tasks.id, id))
  return row
}

async function titlesOf(db: Db): Promise<string[]> {
  return (await db.select().from(tasks)).map((row) => row.title).sort()
}

async function errorOf(work: Promise<unknown>): Promise<unknown> {
  return work.then(
    () => null,
    (error: unknown) => error,
  )
}

describe("un journal par espace", () => {
  test("deux proches qui modifient deux champs d'une même tâche gardent les deux changements", async () => {
    const id = await shareTask(aliceDb, "Gâteau", { due: "2026-05-01" })
    await sharedOf(aliceDb, alice)
    await sharedOf(bobDb, bob)
    await updateTask(aliceDb, id, { title: "Gâteau au chocolat" })
    await updateTask(bobDb, id, { due: "2026-05-02" })
    await sharedOf(bobDb, bob)
    await sharedOf(aliceDb, alice)
    await sharedOf(bobDb, bob)
    for (const db of [aliceDb, bobDb])
      expect(await readTask(db, id)).toMatchObject({ title: "Gâteau au chocolat", due: "2026-05-02" })
  })

  test("chaque journal ne porte que ses lignes, sans rien de personnel dans l'espace", async () => {
    const now = nowIso()
    const stamps = { createdAt: now, updatedAt: now }
    await createTask(aliceDb, { title: "Personnelle", due: null, projectId: null })
    const id = await shareTask(aliceDb, "Partagée", {
      reminderAt: now,
      focusDate: "2026-05-01",
      place: { label: "Maison", latitude: 1, longitude: 2, radius: 100 },
    })
    await aliceDb.insert(taskOverlays).values({ id, reminderAt: now, ...stamps })
    await aliceDb.insert(projects).values({ id: "liste", name: "Courses", spaceId: space.row.id, ...stamps })
    const member = { id: "membre", spaceId: space.row.id, name: "Alice", publicKey: "clé", ...stamps }
    await aliceDb.insert(members).values(member)
    const file = { id: "fichier", taskId: id, name: "a.pdf", contentType: "application/pdf", size: 1, sha256: SHA }
    await aliceDb.insert(attachments).values({ ...file, spaceId: space.row.id, ...stamps })
    const personal = await personalOf(aliceDb, alice)
    const shared = await sharedOf(aliceDb, alice)
    expect(personal).toMatchObject({ pushed: 3, attachments: 0 })
    expect(shared).toMatchObject({ pushed: 4, attachments: 1 })

    const [personalEntry] = await readLog(relay, alice)
    expect(Object.keys(personalEntry ?? {}).sort()).toEqual(["compatibleFrom", "spaces", "taskOverlays", "tasks", "v"])
    expect(JSON.stringify(personalEntry)).not.toContain("Partagée")
    const [entry] = await readLog(relay, space.vault)
    const text = JSON.stringify(entry)
    for (const secret of ["Personnelle", "reminderAt", "focusDate", "place", "Maison", space.row.key])
      expect(text).not.toContain(secret)

    await sharedOf(bobDb, bob)
    expect(await readTask(bobDb, id)).toMatchObject({ spaceId: space.row.id, reminderAt: null, place: null })
    expect(await bobDb.select().from(members)).toMatchObject([{ id: "membre", spaceId: space.row.id }])
    expect(await bobDb.select().from(attachments)).toMatchObject([{ id: "fichier", spaceId: space.row.id }])
    expect(await countPendingRows(bobDb, space.row.id)).toBe(0)
  })

  test("un autre appareil de la même personne découvre l'espace par le journal personnel", async () => {
    await shareTask(aliceDb, "Partagée")
    await personalOf(aliceDb, alice)
    await sharedOf(aliceDb, alice)
    const phone = await createMemoryDb()
    await personalOf(phone, alice)
    expect((await listActiveSpaces(phone)).map(({ id }) => id)).toEqual([space.row.id])
    await sharedOf(phone, alice)
    expect(await titlesOf(phone)).toEqual(["Partagée"])
  })

  test("un espace ne peut ni toucher une ligne d'un autre journal, ni ajouter un espace ou un réglage", async () => {
    const mine = await createTask(aliceDb, { title: "À moi", due: null, projectId: null })
    const later = "2030-01-01T00:00:00.000Z"
    const stamps = { createdAt: later, updatedAt: later, deletedAt: null }
    const hostile = {
      v: 12,
      tasks: [
        {
          id: mine.id,
          title: "Volée",
          description: "",
          due: null,
          priority: 1,
          projectId: null,
          position: 0,
          completedAt: null,
          ...stamps,
        },
      ],
      spaces: [
        { id: "f".repeat(32), name: "Piège", key: "x", serverUrl: "https://mal.test", memberId: "m", ...stamps },
      ],
      taskOverlays: [{ id: mine.id, focusDate: "2026-01-01", ...stamps }],
    }
    await appendToLog(
      { ...baseOf(aliceDb, alice), serverUrl: SERVER_URL, vault: space.vault },
      JSON.stringify(hostile),
      false,
    )
    await sharedOf(aliceDb, alice)
    expect(await readTask(aliceDb, mine.id)).toMatchObject({ title: "À moi", spaceId: null, focusDate: null })
    expect(await aliceDb.select().from(spaces)).toHaveLength(1)
    expect(await aliceDb.select().from(taskOverlays)).toEqual([])
    expect((await readSyncSettings(aliceDb, space.row.id)).skipped).not.toBeNull()
  })

  test("écarte une ligne datée de l'an 9999 sans arrêter l'espace", async () => {
    const id = await shareTask(aliceDb, "Pain")
    await sharedOf(aliceDb, alice)
    const [entry] = await readLog(relay, space.vault)
    const [row] = (entry?.tasks ?? []) as Record<string, unknown>[]
    const absurd = [
      { ...row, title: "Gelée", updatedAt: "9999-12-31T23:59:59.999Z" },
      { ...row, title: "Gelée", clocks: { title: "9999-12-31T23:59:59.999Z" } },
      { ...row, id: "autre", title: "Lait" },
    ]
    const config = { ...baseOf(aliceDb, alice), serverUrl: SERVER_URL, vault: space.vault }
    await appendToLog(config, JSON.stringify({ v: 12, tasks: absurd }), false)
    await sharedOf(aliceDb, alice)
    expect(await titlesOf(aliceDb)).toEqual(["Lait", "Pain"])
    await updateTask(aliceDb, id, { title: "Pain noir" })
    expect((await readTask(aliceDb, id))?.updatedAt.startsWith("20")).toBe(true)
  })

  test("un espace en panne n'arrête que son journal", async () => {
    const other = await newTestSpace("https://en-panne.test")
    const broken = await newTestSpace(SERVER_URL)
    broken.row.key = "pas une clé"
    await joinSpace(aliceDb, other)
    await joinSpace(aliceDb, broken)
    const fetch: FetchLike = (url, init) =>
      url.startsWith(SERVER_URL) ? relay.fetch(url, init) : Promise.reject(new Error("injoignable"))
    const base = baseOf(aliceDb, alice, { fetch })
    await shareTask(aliceDb, "Partagée")
    expect(await errorOf(synchronizeSpace(base, other.row.id))).toMatchObject({ kind: "network" })
    expect(await errorOf(synchronizeSpace(base, broken.row.id))).toMatchObject({ kind: "unreadable" })
    expect(await synchronizeSpace(base, space.row.id)).toMatchObject({ pushed: 1 })
    expect(await synchronizeLog(base, null)).toMatchObject({ pushed: 3 })
  })

  test("un espace fonctionne sans relais personnel", async () => {
    await shareTask(aliceDb, "Partagée")
    const base = { ...baseOf(aliceDb, alice), personal: null }
    expect(await synchronizeLog(base, null)).toMatchObject({ pushed: 0 })
    expect(await synchronizeSpace(base, space.row.id)).toMatchObject({ pushed: 1 })
  })

  test("ne suit plus un espace supprimé du relais, et le note", async () => {
    await shareTask(aliceDb, "Partagée")
    await sharedOf(aliceDb, alice)
    relay.store.deleteUser(space.row.id)
    expect(await errorOf(sharedOf(aliceDb, alice))).toMatchObject({ kind: "deleted" })
    expect(await isGone(aliceDb, space.row.id)).toBe(true)
    const asked = relay.requests.length
    await sharedOf(aliceDb, alice)
    expect(relay.requests).toHaveLength(asked)
    expect(await listActiveSpaces(aliceDb)).toEqual([])
  })

  test("un relais vidé reçoit à nouveau les lignes de l'espace, et elles seules", async () => {
    await shareTask(aliceDb, "Partagée")
    await createTask(aliceDb, { title: "Personnelle", due: null, projectId: null })
    await sharedOf(aliceDb, alice)
    await personalOf(aliceDb, alice)
    relay.store.close()
    relay = openTestRelay()
    expect(await sharedOf(aliceDb, alice)).toMatchObject({ pushed: 1 })
    expect(await countPendingRows(aliceDb)).toBe(0)
  })

  test("un compactage de l'espace ne garde que ses lignes, sans rien perdre", async () => {
    relay.store.close()
    relay = openTestRelay({ maxUserBytes: 20_000 })
    await createTask(aliceDb, { title: "Personnelle", due: null, projectId: null })
    const id = await shareTask(aliceDb, "Version 0")
    await shareTask(aliceDb, "Autre")
    for (let version = 1; version <= 40; version += 1) {
      await updateTask(aliceDb, id, { title: `Version ${version}` })
      await sharedOf(aliceDb, alice)
    }
    expect(relay.store.status(space.row.id).usedBytes).toBeLessThan(12_000)
    const deleted = relay.requests.filter(({ method }) => method === "DELETE")
    expect(deleted.length).toBeGreaterThan(0)
    expect(JSON.stringify(await readLog(relay, space.vault))).not.toContain("Personnelle")
    await sharedOf(bobDb, bob)
    expect(await titlesOf(bobDb)).toEqual(["Autre", "Version 40"])
  })
})

describe("réglages personnels d'une tâche partagée", () => {
  const REMINDER = "2026-05-01T07:00:00.000Z"

  async function remind(db: Db, id: string, changes: Partial<typeof taskOverlays.$inferInsert>): Promise<void> {
    const stamp = touched()
    const row = { id, ...changes, createdAt: stamp.updatedAt, ...stamp }
    await db
      .insert(taskOverlays)
      .values(row)
      .onConflictDoUpdate({ target: taskOverlays.id, set: { ...changes, ...stamp } })
    await db.update(tasks).set(changes).where(eq(tasks.id, id))
  }

  async function personalOnPhone(order: "overlay-first" | "task-first"): Promise<void> {
    const id = await shareTask(aliceDb, "Partagée")
    await sharedOf(aliceDb, alice)
    await remind(aliceDb, id, { reminderAt: REMINDER, focusDate: "2026-05-01" })
    expect(await countPendingRows(aliceDb, space.row.id)).toBe(0)
    await personalOf(aliceDb, alice)
    const phone = await createMemoryDb()
    await joinSpace(phone, space)
    const steps = [() => personalOf(phone, alice), () => sharedOf(phone, alice)]
    for (const step of order === "overlay-first" ? steps : steps.reverse()) await step()
    expect(await readTask(phone, id)).toMatchObject({
      reminderAt: REMINDER,
      focusDate: "2026-05-01",
      title: "Partagée",
    })
    expect(await countPendingRows(phone, space.row.id)).toBe(0)

    await sharedOf(bobDb, bob)
    await updateTask(bobDb, id, { title: "Renommée" })
    await sharedOf(bobDb, bob)
    await sharedOf(phone, alice)
    expect(await readTask(phone, id)).toMatchObject({ reminderAt: REMINDER, title: "Renommée" })
    expect(await readTask(bobDb, id)).toMatchObject({ reminderAt: null, focusDate: null })

    await remind(aliceDb, id, { reminderAt: null })
    await personalOf(aliceDb, alice)
    await personalOf(phone, alice)
    expect(await readTask(phone, id)).toMatchObject({ reminderAt: null, focusDate: "2026-05-01" })
  }

  test("survivent quand ils arrivent avant la tâche", () => personalOnPhone("overlay-first"))
  test("survivent quand ils arrivent après la tâche", () => personalOnPhone("task-first"))

  test("deux appareils qui règlent chacun un champ hors ligne gardent les deux", async () => {
    const id = await shareTask(aliceDb, "Partagée")
    await sharedOf(aliceDb, alice)
    const phone = await createMemoryDb()
    await joinSpace(phone, space)
    await sharedOf(phone, alice)
    await remind(aliceDb, id, { reminderAt: REMINDER })
    await remind(phone, id, { focusDate: "2026-05-01" })
    for (const db of [aliceDb, phone, aliceDb]) await personalOf(db, alice)
    for (const db of [aliceDb, phone])
      expect(await readTask(db, id)).toMatchObject({ reminderAt: REMINDER, focusDate: "2026-05-01" })
  })

  test("un réglage ne touche pas une tâche personnelle de même identifiant", async () => {
    const task = await createTask(aliceDb, { title: "À moi", due: null, projectId: null })
    const now = nowIso()
    const overlay = { id: task.id, focusDate: "2026-05-01", createdAt: now, updatedAt: now, deletedAt: null }
    const decoded = decodePayload({ v: 12, taskOverlays: [overlay] })
    if (decoded.kind !== "ok") throw new Error("envoi illisible")
    await applyPayload(aliceDb, decoded.payload, 1)
    expect((await readTask(aliceDb, task.id))?.focusDate).toBeNull()
  })
})

describe("changement de clé d'un espace", () => {
  function notice(next: TestSpace): string {
    return JSON.stringify({ v: 12, rotation: { spaceId: next.row.id, from: "membre", seals: {} } })
  }

  const spaceConfig = (db: Db, vault: Vault) => ({ ...baseOf(db, vault), serverUrl: SERVER_URL, vault: space.vault })

  /** What the sharing side does once it knows the new key. */
  async function moveTo(db: Db, next: TestSpace): Promise<void> {
    await db.insert(spaces).values(next.row).onConflictDoNothing()
    await db.update(tasks).set({ spaceId: next.row.id, syncVersion: null }).where(eq(tasks.spaceId, space.row.id))
    await restartFromLog(db, null, next.row.id)
  }

  test("applique ce qui précède l'annonce, ignore la suite et ne pousse plus rien", async () => {
    const next = await newTestSpace(SERVER_URL)
    await shareTask(aliceDb, "Avant")
    await sharedOf(aliceDb, alice)
    await appendToLog(spaceConfig(aliceDb, alice), notice(next), false)
    await appendToLog(spaceConfig(aliceDb, alice), "du charabia", false)
    await shareTask(bobDb, "En attente")
    await sharedOf(bobDb, bob)
    expect(await titlesOf(bobDb)).toEqual(["Avant", "En attente"])
    expect(await rotationOf(bobDb, space.row.id)).toMatchObject({ spaceId: next.row.id })
    expect(await countPendingRows(bobDb, space.row.id)).toBe(1)
    const asked = relay.requests.length
    await sharedOf(bobDb, bob)
    expect(relay.requests).toHaveLength(asked)
  })

  test("un changement poussé juste après l'annonce atteint le nouveau journal", async () => {
    const next = await newTestSpace(SERVER_URL)
    const id = await shareTask(aliceDb, "Pain")
    await sharedOf(aliceDb, alice)
    await sharedOf(bobDb, bob)
    await updateTask(bobDb, id, { title: "Pain noir" })
    let announced = false
    const racing: FetchLike = async (url, init) => {
      if (init.method === "POST" && !announced) {
        announced = true
        await appendToLog(spaceConfig(aliceDb, alice), notice(next), false)
      }
      return relay.fetch(url, init)
    }
    await sharedOf(bobDb, bob, { fetch: racing })
    expect(await rotationOf(bobDb, space.row.id)).not.toBeNull()
    for (const db of [aliceDb, bobDb]) await moveTo(db, next)
    await synchronizeSpace(baseOf(aliceDb, alice), next.row.id)
    expect((await synchronizeSpace(baseOf(bobDb, bob), next.row.id)).pushed).toBe(1)
    await synchronizeSpace(baseOf(aliceDb, alice), next.row.id)
    expect(await titlesOf(aliceDb)).toEqual(["Pain noir"])
    expect(await countPendingRows(aliceDb, next.row.id)).toBe(0)
  })

  test("un envoi accepté après le déménagement des lignes ne les croit pas envoyées", async () => {
    const next = await newTestSpace(SERVER_URL)
    const id = await shareTask(aliceDb, "Pain")
    const moving: FetchLike = async (url, init) => {
      const response = await relay.fetch(url, init)
      if (init.method === "POST") await moveTo(aliceDb, next)
      return response
    }
    await sharedOf(aliceDb, alice, { fetch: moving })
    expect(await readTask(aliceDb, id)).toMatchObject({ spaceId: next.row.id, syncVersion: null })
  })

  test("une ligne reçue identique à celle en attente cesse d'être en attente", async () => {
    await shareTask(aliceDb, "Pain")
    await sharedOf(aliceDb, alice)
    await sharedOf(bobDb, bob)
    await restartFromLog(bobDb, null, space.row.id)
    expect(await countPendingRows(bobDb, space.row.id)).toBe(1)
    expect((await sharedOf(bobDb, bob)).pushed).toBe(0)
    expect(await countPendingRows(bobDb, space.row.id)).toBe(0)
  })

  test("un journal raccourci ne reçoit rien tant que la clé n'a pas été vérifiée", async () => {
    for (const title of ["Un", "Deux", "Trois"]) {
      await shareTask(aliceDb, title)
      await sharedOf(aliceDb, alice)
    }
    await sharedOf(bobDb, bob)
    for (const title of ["Quatre", "Cinq"]) {
      await shareTask(aliceDb, title)
      await sharedOf(aliceDb, alice)
    }
    relay.store.deleteThrough(space.row.id, 4)
    await shareTask(bobDb, "De Bob")
    expect((await sharedOf(bobDb, bob)).pushed).toBe(0)
    expect((await sharedOf(bobDb, bob)).pushed).toBe(0)
    await bobDb.delete(syncState).where(eq(syncState.key, `cut:${space.row.id}`))
    expect((await sharedOf(bobDb, bob)).pushed).toBe(1)
    await recordCut(aliceDb, space.row.id)
    expect((await personalOf(aliceDb, alice)).pushed).toBe(1)
  })
})

describe("relais aux inscriptions fermées", () => {
  let directory: string

  beforeEach(async () => {
    directory = mkdtempSync(join(tmpdir(), "tickleaf-sync-"))
    const path = join(directory, "relay.db")
    relay.store.close()
    relay = openTestRelay({}, path)
    await personalOf(aliceDb, alice)
    relay.store.close()
    relay = openTestRelay({ allowSignup: false }, path)
    await shareTask(aliceDb, "Partagée")
  })
  afterEach(() => rmSync(directory, { recursive: true, force: true }))

  const revealing = () => relay.requests.filter(({ body }) => body.includes("sponsor"))

  test("un compte connu ouvre l'espace, et ne se montre qu'après un refus", async () => {
    expect(await sharedOf(aliceDb, alice)).toMatchObject({ pushed: 1 })
    const posts = relay.requests.filter(({ method }) => method === "POST")
    expect(posts.map(({ body }) => body.includes(alice.credentials.userId))).toEqual([false, true])
    await shareTask(aliceDb, "Suite")
    await sharedOf(aliceDb, alice)
    expect(revealing()).toHaveLength(1)
    expect(await sharedOf(bobDb, bob)).toMatchObject({ pulled: 2 })
  })

  test("un compte inconnu du relais n'ouvre rien", async () => {
    await shareTask(bobDb, "Partagée")
    expect(await errorOf(sharedOf(bobDb, bob))).toMatchObject({ kind: "closed" })
    expect(relay.store.check(space.row.id, "x")).toBe("unknown")
  })

  test("le compte personnel ne se montre jamais au relais de quelqu'un d'autre", async () => {
    const error = await errorOf(sharedOf(aliceDb, alice, { serverUrl: "https://chez-moi.test" }))
    expect(error).toBeInstanceOf(SyncError)
    expect(revealing()).toEqual([])
  })
})
