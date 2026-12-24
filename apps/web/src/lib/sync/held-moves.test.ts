import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join as joinPath } from "node:path"
import type { Space } from "@tickleaf/core"
import { attachments, heldMoves, projects, tasks } from "@tickleaf/db"
import { and, eq, isNull } from "@tickleaf/db/orm"
import { labels } from "../labels"
import { seedUpdateClock } from "../services/clock"
import { createProject, listProjects, moveProject, undoProjectMove } from "../services/projects"
import { createSection, listSections } from "../services/sections"
import { createSubtask, createTask, listAllTasks, restoreTask, setFocus, updateTask } from "../services/tasks"
import {
  answerLeftSpace,
  leaveSpace,
  listLeftSpaces,
  settleSpaces,
  shareProject,
  spaceVault,
  stopSharingProject,
} from "../sharing"
import {
  closeRelays,
  invite,
  join,
  newSpace,
  openRelay,
  type Person,
  person,
  relay,
  remove,
  syncAll,
  taskNamed,
} from "../test-support/family"
import { serialAccess } from "../test-support/memory-db"
import { openDevice, syncDevice } from "../test-support/space-devices"
import { openTestRelay, type TestRelay } from "../test-support/sync-relay"
import { synchronize } from "./sync-client"
import { countPendingRows, PERSONAL_LOG } from "./sync-tables"
import type { FetchLike } from "./sync-transport"

// What moves into a shared list leaves my own log only once the log of the group has it: my other devices read both.

let phone: Person
let tablet: Person
let space: Space
let listId: string
let folder: string

const online: FetchLike = (url, init) => relay.fetch(url, init)

/** The connection drops each time something is sent to the group, before the relay has it or before its answer. */
function cutWhenSending(device: Person, moment: "before" | "after" = "before"): void {
  device.fetch = async (url, init) => {
    const isForGroup = (new Headers(init.headers).get("Authorization") ?? "").includes(space.id)
    if (init.method !== "POST" || !isForGroup) return online(url, init)
    if (moment === "after") await online(url, init)
    throw new TypeError("connexion coupée")
  }
}

function reconnect(device: Person): void {
  device.fetch = online
}

/** The same database, opened by an app that has just started. */
async function restarted(device: Person): Promise<Person> {
  const { db, masterKey, fetch } = device
  seedUpdateClock(null)
  const access = serialAccess(db)
  const upkeep = { settle: () => access((tx) => settleSpaces(tx, masterKey)), maintain: async () => [] }
  const opened = await openDevice(fetch, masterKey, true, { access, upkeep })
  return Object.assign(opened, { db, access, name: device.name })
}

/** What this device shows: each list with its tasks, the shared ones marked with a star. */
async function shownOn({ db }: Person): Promise<string[]> {
  const lists = await listProjects(db)
  const all = await listAllTasks(db)
  return lists
    .map(({ id, name, spaceId }) => {
      const titles = all.filter(({ projectId }) => projectId === id).map(({ title }) => title)
      return `${name}${spaceId ? "*" : ""} : ${titles.sort().join(", ")}`
    })
    .sort()
}

async function heldOn({ db }: Person): Promise<number> {
  return db.$count(heldMoves)
}

beforeEach(async () => {
  seedUpdateClock(null)
  folder = mkdtempSync(joinPath(tmpdir(), "tickleaf-retenue-"))
  openRelay()
  phone = await person("Ana")
  tablet = await person("Ana", { masterKey: phone.masterKey })
  space = await newSpace(phone)
  const list = await createProject(phone.db, "Courses")
  listId = list.id
  for (const title of ["Pain", "Lait"]) await createTask(phone.db, { title, due: null, projectId: list.id })
  await syncAll(phone, tablet)
})

afterEach(() => {
  closeRelays()
  rmSync(folder, { recursive: true })
  seedUpdateClock(null)
})

const BEFORE = ["Courses : Lait, Pain"]
const AFTER = ["Courses* : Lait, Pain"]
const FULL = 100_000
const ROOM_FOR_ONE = 250_000

describe("une liste partagée ne disparaît pas de mes autres appareils", () => {
  test("connexion coupée avant que le groupe reçoive la liste : elle reste, même après un redémarrage, et le reste de mon journal part", async () => {
    await shareProject(phone.db, listId, space.id)
    await createTask(phone.db, { title: "Rappeler Bo", due: null, projectId: null })
    cutWhenSending(phone)
    await syncAll(phone, tablet)
    expect(await shownOn(phone)).toEqual(AFTER)
    expect(await shownOn(tablet)).toEqual(BEFORE)
    expect(await taskNamed(tablet, "Rappeler Bo")).toMatchObject({ projectId: null })
    expect(await countPendingRows(phone.db, PERSONAL_LOG)).toBe(0)

    phone = await restarted(phone)
    await syncAll(phone, tablet)
    expect(await shownOn(tablet)).toEqual(BEFORE)
    reconnect(phone)
    await syncAll(phone, tablet)
    expect(await shownOn(tablet)).toEqual(AFTER)
    expect(await heldOn(phone)).toBe(0)
  })

  test("réponse du relais perdue : la liste passe au groupe à la synchronisation suivante", async () => {
    await shareProject(phone.db, listId, space.id)
    cutWhenSending(phone, "after")
    await syncDevice(phone)
    expect(await heldOn(phone)).toBeGreaterThan(0)
    reconnect(phone)
    await syncAll(phone, tablet)
    expect(await shownOn(tablet)).toEqual(AFTER)
    expect(await heldOn(phone)).toBe(0)
  })

  describe("sur un relais plein", () => {
    const ALL = "Lait, Pain, Riz, Sel, Thé"
    let store: TestRelay["store"] | null = null

    function limitRelay(maxTotalBytes: number): void {
      store?.close()
      const opened = openTestRelay({ maxTotalBytes }, joinPath(folder, "relais.db"))
      store = opened.store
      relay.fetch = opened.fetch
    }

    beforeEach(async () => {
      limitRelay(0)
      for (const title of ["Riz", "Thé", "Sel"]) {
        const { id } = await createTask(phone.db, { title, due: null, projectId: listId })
        await updateTask(phone.db, id, { description: "x".repeat(20_000) })
      }
      await syncAll(phone, tablet)
    })

    afterEach(() => {
      store?.close()
      store = null
    })

    test("l’app redémarre, puis il y a de la place : rien ne manque à aucun moment", async () => {
      limitRelay(FULL)
      await shareProject(phone.db, listId, space.id)
      expect(await phone.engine.syncAll()).toEqual({ ok: false, message: expect.any(String) })
      expect(phone.engine.statusOf(space.id).state).toBe("error")
      phone = await restarted(phone)
      await syncAll(phone, tablet)
      expect(await shownOn(tablet)).toEqual([`Courses : ${ALL}`])
      limitRelay(0)
      await syncAll(phone, tablet)
      expect(await shownOn(tablet)).toEqual([`Courses* : ${ALL}`])
      expect(await heldOn(phone)).toBe(0)
    })

    test("avec de la place pour un seul des deux envois, la liste passe avant la suppression", async () => {
      limitRelay(ROOM_FOR_ONE)
      await shareProject(phone.db, listId, space.id)
      await syncAll(phone, tablet)
      expect(await shownOn(tablet)).toContain(`Courses* : ${ALL}`)
      limitRelay(0)
      await syncAll(phone, tablet)
      expect(await shownOn(tablet)).toEqual([`Courses* : ${ALL}`])
    })
  })

  test("une partie seulement est passée : mes autres appareils gardent toute la liste", async () => {
    await shareProject(phone.db, listId, space.id)
    const vault = await spaceVault(space)
    let sent = 0
    const fetch: FetchLike = async (url, init) => {
      if (init.method === "POST") sent += 1
      if (sent > 2) throw new TypeError("connexion coupée")
      return online(url, init)
    }
    const config = { serverUrl: space.serverUrl, vault, fetch, access: phone.access, spaceId: space.id }
    await expect(synchronize({ ...config, pushBatchSize: 1 })).rejects.toThrow(labels.sync.errors.network)
    cutWhenSending(phone)
    await syncAll(phone, tablet)
    expect((await shownOn(tablet)).at(-1)).toMatch(/^Courses\* : (Lait|Pain)$/)
    expect(await shownOn(tablet)).toContain("Courses : Lait, Pain")
    reconnect(phone)
    await syncAll(phone, tablet)
    expect(await shownOn(tablet)).toEqual(AFTER)
  })
})

describe("ce qui rejoint un groupe existant attend aussi", () => {
  let shared: string

  beforeEach(async () => {
    const list = await createProject(phone.db, "Maison")
    shared = (await shareProject(phone.db, list.id, space.id)).id
    await syncAll(phone, tablet)
    cutWhenSending(phone)
  })

  test("un projet glissé dans une liste partagée", async () => {
    await moveProject(phone.db, listId, shared)
    await syncAll(phone, tablet)
    expect(await shownOn(tablet)).toEqual([...BEFORE, "Maison* : "])
    reconnect(phone)
    await syncAll(phone, tablet)
    expect(await shownOn(tablet)).toEqual([...AFTER, "Maison* : "])
  })

  test("une tâche seule, avec sa sous-tâche", async () => {
    const bread = await taskNamed(phone, "Pain")
    await createSubtask(phone.db, bread.id, "Complet")
    await syncAll(phone, tablet)
    await updateTask(phone.db, bread.id, { projectId: shared })
    await syncAll(phone, tablet)
    expect(await shownOn(tablet)).toEqual([...BEFORE, "Maison* : "])
    expect((await taskNamed(tablet, "Complet")).parentId).toBe(bread.id)
    reconnect(phone)
    await syncAll(phone, tablet)
    expect(await shownOn(tablet)).toEqual(["Courses : Lait", "Maison* : Pain"])
    expect((await taskNamed(tablet, "Complet")).parentId).toBe((await taskNamed(tablet, "Pain")).id)
  })
})

describe("rien n’est retenu pour toujours", () => {
  beforeEach(() => cutWhenSending(phone))

  test("le déplacement annulé", async () => {
    const list = await createProject(phone.db, "Maison")
    const { id: shared } = await shareProject(phone.db, list.id, space.id)
    const move = await moveProject(phone.db, listId, shared)
    await syncAll(phone, tablet)
    if (move) await undoProjectMove(phone.db, move)
    await updateTask(phone.db, (await taskNamed(phone, "Pain")).id, { title: "Pain bis" })
    await syncAll(phone, tablet)
    expect(await shownOn(tablet)).toEqual(["Courses : Lait, Pain bis"])
    reconnect(phone)
    await syncAll(phone, tablet)
    expect(await shownOn(tablet)).toEqual(["Courses : Lait, Pain bis", "Maison* : "])
    expect(await heldOn(phone)).toBe(0)
  })

  test("la tâche annulée seule, puis déplacée de nouveau", async () => {
    const list = await createProject(phone.db, "Maison")
    const { id: shared } = await shareProject(phone.db, list.id, space.id)
    const bread = await taskNamed(phone, "Pain")
    await restoreTask(phone.db, await updateTask(phone.db, bread.id, { projectId: shared }))
    await updateTask(phone.db, bread.id, { projectId: shared })
    await syncAll(phone, tablet)
    expect(await shownOn(tablet)).toEqual(BEFORE)
    reconnect(phone)
    await syncAll(phone, tablet)
    expect(await shownOn(tablet)).toEqual(["Courses : Lait", "Maison* : Pain"])
  })

  test("la liste reprise pour moi seul", async () => {
    const { id } = await shareProject(phone.db, listId, space.id)
    await syncAll(phone, tablet)
    await stopSharingProject(phone.db, id)
    await syncAll(phone, tablet)
    expect(await shownOn(tablet)).toEqual(BEFORE)
    expect(await heldOn(phone)).toBe(0)
  })

  test("la liste supprimée dans le groupe avant d’y arriver", async () => {
    const { id } = await shareProject(phone.db, listId, space.id)
    const deletedAt = new Date().toISOString()
    await phone.db.update(projects).set({ deletedAt, syncVersion: null }).where(eq(projects.id, id))
    await phone.db.update(tasks).set({ deletedAt, syncVersion: null }).where(eq(tasks.spaceId, space.id))
    await syncAll(phone, tablet)
    expect(await shownOn(tablet)).toEqual([])
    expect(await heldOn(phone)).toBe(0)
  })

  test("le groupe quitté sans attendre", async () => {
    await shareProject(phone.db, listId, space.id)
    await syncAll(phone, tablet)
    await leaveSpace(phone.access, phone.remote, space.id, { losingChanges: true }).catch(() => undefined)
    reconnect(phone)
    await leaveSpace(phone.access, phone.remote, space.id, { losingChanges: true }).catch(() => undefined)
    await syncAll(phone, tablet)
    expect(await heldOn(phone)).toBe(0)
    expect(await countPendingRows(phone.db, PERSONAL_LOG)).toBe(0)
  })

  test("le groupe supprimé du relais : la liste reste partout, puis redevient la mienne", async () => {
    const { id } = await shareProject(phone.db, listId, space.id)
    await syncAll(phone, tablet)
    reconnect(phone)
    relay.store.deleteUser(space.id)
    await syncAll(phone, tablet)
    expect(await shownOn(phone)).toEqual(AFTER)
    expect(await shownOn(tablet)).toEqual(BEFORE)
    expect(await countPendingRows(phone.db, PERSONAL_LOG)).toBe(0)
    await stopSharingProject(phone.db, id)
    await syncAll(phone, tablet)
    expect(await heldOn(phone)).toBe(0)
    expect(await shownOn(phone)).toEqual(BEFORE)
    expect(await shownOn(tablet)).toEqual(BEFORE)
  })

  test("mon accès retiré : plus rien n’attend, et la liste gardée revient partout", async () => {
    reconnect(phone)
    const bo = await person("Bo")
    await join(bo, (await invite(phone)).link)
    await syncAll(bo, phone, tablet)
    cutWhenSending(phone)
    await shareProject(phone.db, listId, space.id)
    await syncAll(phone, tablet)
    expect(await shownOn(tablet)).toEqual(BEFORE)
    await remove(bo, "Ana")
    reconnect(phone)
    await syncAll(phone, tablet)
    expect(await heldOn(phone)).toBe(0)
    expect(await countPendingRows(phone.db, PERSONAL_LOG)).toBe(0)
    const [left] = await listLeftSpaces(phone.db)
    await answerLeftSpace(phone.db, left?.id ?? "", { keep: true })
    await syncAll(phone, tablet)
    expect(await shownOn(phone)).toEqual(BEFORE)
    expect(await shownOn(tablet)).toEqual(BEFORE)
  })

  test("une tâche trop grosse pour voyager n’arrête pas les autres", async () => {
    const bread = await taskNamed(phone, "Pain")
    await phone.db
      .update(tasks)
      .set({ description: "é".repeat(3.5 * 1024 * 1024) })
      .where(eq(tasks.id, bread.id))
    await shareProject(phone.db, listId, space.id)
    reconnect(phone)
    await syncAll(phone, tablet)
    expect(await heldOn(phone)).toBe(0)
    expect(await shownOn(tablet)).toEqual(["Courses* : Lait"])
  })
})

describe("pendant l’attente", () => {
  beforeEach(async () => {
    await shareProject(phone.db, listId, space.id)
    cutWhenSending(phone)
    await syncAll(phone, tablet)
  })

  test("mon journal réécrit en entier garde la liste, puis la laisse partir", async () => {
    const usedBytes = 1_000_000
    const bloated: FetchLike = async (url, init) => {
      const answer = await online(url, init)
      if (init.method !== "GET" || !answer.ok) return answer
      return Response.json({ ...((await answer.json()) as object), usedBytes, maxBytes: usedBytes })
    }
    await synchronize({
      serverUrl: "https://tickleaf.test",
      vault: phone.vault,
      fetch: bloated,
      access: phone.access,
    })
    expect(relay.requests.some(({ method, path }) => method === "DELETE" && path.includes("log"))).toBe(true)
    const newcomer = await person("Ana", { masterKey: phone.masterKey })
    await syncAll(newcomer)
    expect(await shownOn(newcomer)).toEqual(BEFORE)
    reconnect(phone)
    await syncAll(phone, newcomer, tablet)
    expect(await shownOn(newcomer)).toEqual(AFTER)
    expect(await shownOn(tablet)).toEqual(AFTER)
  })

  test("ce que je change sur l’autre appareil suit la liste dans le groupe", async () => {
    const bread = await taskNamed(tablet, "Pain")
    await updateTask(tablet.db, bread.id, { title: "Pain complet", due: "2026-12-24" })
    await setFocus(tablet.db, [bread.id], "2026-12-24")
    await createSubtask(tablet.db, bread.id, "Tranché")
    const jam = await createTask(tablet.db, { title: "Confiture", due: null, projectId: listId })
    await createSubtask(tablet.db, jam.id, "Fraise")
    const now = new Date().toISOString()
    const file = { name: "ticket.pdf", contentType: "application/pdf", size: 3, sha256: "a".repeat(64) }
    const ids = { id: crypto.randomUUID(), taskId: bread.id }
    await tablet.db.insert(attachments).values({ ...file, ...ids, createdAt: now, updatedAt: now })
    await syncAll(tablet, phone, tablet)
    expect(await shownOn(phone)).toEqual(["Courses* : Confiture, Lait, Pain complet"])
    expect(await shownOn(tablet)).toEqual(["Courses : Confiture, Lait, Pain complet"])

    reconnect(phone)
    await syncAll(phone, tablet)
    for (const device of [phone, tablet]) {
      expect(await shownOn(device)).toEqual(["Courses* : Confiture, Lait, Pain complet"])
      const copy = await taskNamed(device, "Pain complet")
      expect(copy).toMatchObject({ spaceId: space.id, due: "2026-12-24", focusDate: "2026-12-24" })
      expect((await taskNamed(device, "Tranché")).parentId).toBe(copy.id)
      expect((await taskNamed(device, "Fraise")).parentId).toBe((await taskNamed(device, "Confiture")).id)
      const files = await device.db.select().from(attachments).where(isNull(attachments.deletedAt))
      expect(files).toMatchObject([{ taskId: copy.id, spaceId: space.id }])
    }
    expect(await heldOn(phone)).toBe(0)
    const pending = and(isNull(tasks.syncVersion), isNull(tasks.deletedAt))
    expect(await phone.db.select().from(tasks).where(pending)).toEqual([])
  })

  test("une section ajoutée sur l’autre appareil suit aussi, avec ses tâches", async () => {
    const { id: sectionId } = await createSection(tablet.db, listId, "Frais")
    await createTask(tablet.db, { title: "Beurre", due: null, projectId: listId, sectionId })
    await syncAll(tablet, phone)
    reconnect(phone)
    await syncAll(phone, tablet)
    for (const device of [phone, tablet]) {
      const [section, ...others] = await listSections(device.db)
      expect(others).toEqual([])
      expect(section).toMatchObject({ name: "Frais", spaceId: space.id })
      expect(await taskNamed(device, "Beurre")).toMatchObject({ sectionId: section?.id, spaceId: space.id })
    }
  })

  test("une liste supprimée sur l’autre appareil n’y revient pas, et le groupe garde sa copie", async () => {
    const deletedAt = new Date().toISOString()
    await tablet.db.update(projects).set({ deletedAt, syncVersion: null }).where(eq(projects.id, listId))
    await syncAll(tablet, phone)
    expect(await shownOn(tablet)).toEqual([])
    reconnect(phone)
    await syncAll(phone, tablet)
    expect(await shownOn(tablet)).toEqual(AFTER)
  })
})

test("l’app envoie d’elle-même la suppression dès que le groupe a la liste", async () => {
  const access = serialAccess(phone.db)
  const { engine } = await openDevice(online, phone.masterKey, true, {
    access,
    upkeep: { settle: async () => [], maintain: async () => [] },
    pushDelays: { personalMs: 20, sharedMs: 1 },
  })
  await shareProject(phone.db, listId, space.id)
  engine.pushSoon()
  for (let wait = 0; wait < 100 && (await countPendingRows(phone.db)) + (await heldOn(phone)) > 0; wait += 1) {
    await Bun.sleep(20)
  }
  await engine.stop()
  await syncDevice(tablet)
  expect(await shownOn(tablet)).toEqual(AFTER)
})
