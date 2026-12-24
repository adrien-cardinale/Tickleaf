import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import type { Space } from "@tickleaf/core"
import { attachments, heldMoves, projects } from "@tickleaf/db"
import { and, eq, isNull } from "@tickleaf/db/orm"
import { seedUpdateClock } from "../services/clock"
import { createProject, listProjects, moveProject, renameProject, undoProjectMove } from "../services/projects"
import { createSection, listSections } from "../services/sections"
import { completeTask, createSubtask, createTask, listAllTasks, restoreTask, updateTask } from "../services/tasks"
import { shareProject } from "../sharing"
import {
  closeRelays,
  invite,
  join,
  newSpace,
  openRelay,
  type Person,
  person,
  relay,
  syncAll,
  taskNamed,
} from "../test-support/family"
import { serialAccess } from "../test-support/memory-db"
import { openDevice, syncDevice } from "../test-support/space-devices"
import { countPendingRows, PERSONAL_LOG } from "./sync-tables"

// "Undo" after a move into a shared list: what was added to the copies meanwhile, by whom ever, comes back with it.

let phone: Person
let tablet: Person
let bo: Person
let space: Space
let shared: string
let listId: string

const REMINDER = "2026-12-24T08:00:00.000Z"

function cutGroup(device: Person): void {
  device.fetch = async (url, init) => {
    const isForGroup = (new Headers(init.headers).get("Authorization") ?? "").includes(space.id)
    if (init.method === "POST" && isForGroup) throw new TypeError("connexion coupée")
    return relay.fetch(url, init)
  }
}

function reconnect(device: Person): void {
  device.fetch = (url, init) => relay.fetch(url, init)
}

async function attach({ db }: Person, taskId: string, name: string, spaceId: string | null = null): Promise<string> {
  const now = new Date().toISOString()
  const id = crypto.randomUUID()
  const file = { id, name, taskId, spaceId, contentType: "application/pdf", size: 3, sha256: "a".repeat(64) }
  await db.insert(attachments).values({ ...file, createdAt: now, updatedAt: now })
  return id
}

/** Every visible row with what it hangs on: a list, a task or a file whose place is gone shows a question mark. */
async function treeOf({ db }: Person): Promise<string[]> {
  const lists = await db.select().from(projects).where(isNull(projects.deletedAt))
  const all = await listAllTasks(db)
  const files = await db.select().from(attachments).where(isNull(attachments.deletedAt))
  const star = (spaceId: string | null) => (spaceId === null ? "" : "*")
  const nameOf = (id: string | null) => (id === null ? "" : `${lists.find((list) => list.id === id)?.name ?? "?"} / `)
  const titleOf = (id: string | null) => (id === null ? "" : `${all.find((task) => task.id === id)?.title ?? "?"} / `)
  return [
    ...lists.map(({ name, parentId, spaceId }) => `${nameOf(parentId)}${name}${star(spaceId)}`),
    ...all.map(
      ({ title, projectId, parentId, spaceId }) => `${nameOf(projectId)}${titleOf(parentId)}${title}${star(spaceId)}`,
    ),
    ...files.map(({ name, taskId, spaceId }) => `${titleOf(taskId)}${name}${star(spaceId)}`),
  ].sort()
}

async function heldOn({ db }: Person): Promise<number> {
  return db.$count(heldMoves)
}

async function move() {
  const done = await moveProject(phone.db, listId, shared)
  if (!done) throw new Error("déplacement refusé")
  return done
}

beforeEach(async () => {
  seedUpdateClock(null)
  openRelay()
  phone = await person("Ana")
  tablet = await person("Ana", { masterKey: phone.masterKey })
  bo = await person("Bo")
  space = await newSpace(phone)
  shared = (await shareProject(phone.db, (await createProject(phone.db, "Maison")).id, space.id)).id
  listId = (await createProject(phone.db, "Courses")).id
  for (const title of ["Pain", "Lait"]) await createTask(phone.db, { title, due: null, projectId: listId })
  await syncAll(phone, tablet)
  await join(bo, (await invite(phone)).link)
  await syncAll(phone, tablet, bo)
})

afterEach(() => {
  closeRelays()
  seedUpdateClock(null)
})

const EVERYTHING = [
  "Courses",
  "Courses / Cadeau",
  "Courses / Lait",
  "Courses / Pain",
  "Lait / Demi-écrémé",
  "Lait / ticket.pdf",
  "Maison*",
]

async function addOnTablet(): Promise<void> {
  const milk = await taskNamed(tablet, "Lait")
  await createSubtask(tablet.db, milk.id, "Demi-écrémé")
  await attach(tablet, milk.id, "ticket.pdf")
  await createTask(tablet.db, { title: "Cadeau", due: null, projectId: milk.projectId })
}

async function expectEverywhere(tree: string[]): Promise<void> {
  await syncAll(phone, tablet, bo)
  expect(await treeOf(phone)).toEqual(tree)
  expect(await treeOf(tablet)).toEqual(tree)
  expect(await treeOf(bo)).toEqual(["Maison*"])
  expect(await heldOn(phone)).toBe(0)
  for (const device of [phone, tablet]) {
    expect(await countPendingRows(device.db, PERSONAL_LOG)).toBe(0)
    expect(await countPendingRows(device.db, space.id)).toBe(0)
  }
}

describe("annuler le déplacement d’une liste", () => {
  test("ramène ce que mon autre appareil y avait ajouté sans le savoir", async () => {
    const done = await move()
    await addOnTablet()
    await syncDevice(tablet)
    await syncDevice(phone)
    await undoProjectMove(phone.db, done)
    expect(await treeOf(phone)).toEqual(EVERYTHING)
    await expectEverywhere(EVERYTHING)
  })

  test("de même quand le groupe ne répond jamais, et plus rien n’attend", async () => {
    cutGroup(phone)
    const done = await move()
    await addOnTablet()
    await syncAll(tablet, phone)
    expect(await heldOn(phone)).toBeGreaterThan(0)
    await undoProjectMove(phone.db, done)
    expect(await heldOn(phone)).toBe(0)
    await syncAll(phone, tablet)
    expect(await treeOf(tablet)).toEqual(EVERYTHING)
    reconnect(phone)
    await expectEverywhere(EVERYTHING)
  })

  test("ramène ce que moi et un proche avons ajouté à la liste partagée", async () => {
    const done = await move()
    await syncAll(phone, bo)
    const milk = await taskNamed(bo, "Lait")
    await createSubtask(bo.db, milk.id, "Demi-écrémé")
    await attach(bo, milk.id, "ticket.pdf", space.id)
    await createSection(bo.db, done.id, "Frais")
    await syncAll(bo, phone)
    const [section] = await listSections(phone.db)
    const gift = { title: "Cadeau", due: null, projectId: done.id, sectionId: section?.id }
    await createTask(phone.db, gift)
    const sublist = await createProject(phone.db, "Fêtes", done.id)
    const party = await createTask(phone.db, { title: "Bougies", due: null, projectId: sublist.id })
    await updateTask(phone.db, party.id, { reminderAt: REMINDER })

    await undoProjectMove(phone.db, done)
    const tree = [...EVERYTHING, "Courses / Fêtes", "Fêtes / Bougies"].sort()
    expect(await treeOf(phone)).toEqual(tree)
    await expectEverywhere(tree)
    for (const device of [phone, tablet]) {
      const [kept] = await listSections(device.db)
      expect(kept).toMatchObject({ name: "Frais", projectId: listId, spaceId: null })
      expect((await taskNamed(device, "Cadeau")).sectionId).toBe(kept?.id as string)
      expect((await taskNamed(device, "Bougies")).reminderAt).toBe(REMINDER)
    }
  })

  test("garde ce qui a été changé pendant l’attente et sur la liste partagée", async () => {
    const done = await move()
    const bread = await taskNamed(tablet, "Pain")
    await updateTask(tablet.db, bread.id, { title: "Pain complet", reminderAt: REMINDER })
    await syncAll(tablet, phone, bo)
    await updateTask(bo.db, (await taskNamed(bo, "Lait")).id, { description: "Bio" })
    await completeTask(bo.db, (await taskNamed(bo, "Lait")).id)
    await renameProject(bo.db, done.id, "Marché")
    await syncAll(bo, phone)
    await updateTask(phone.db, (await taskNamed(phone, "Lait")).id, { focusDate: "2026-12-24" })
    await undoProjectMove(phone.db, done)
    await syncAll(phone, tablet, bo)
    for (const device of [phone, tablet]) {
      expect((await listProjects(device.db)).find(({ id }) => id === listId)).toMatchObject({ name: "Marché" })
      expect(await taskNamed(device, "Pain complet")).toMatchObject({ id: bread.id, reminderAt: REMINDER })
      const milk = { description: "Bio", completedAt: expect.any(String), focusDate: "2026-12-24", spaceId: null }
      expect(await taskNamed(device, "Lait")).toMatchObject(milk)
    }
  })

  test("ne touche pas au sous-projet archivé, qui n’avait pas suivi", async () => {
    const old = await createProject(phone.db, "Ancien", listId)
    await phone.db.update(projects).set({ archivedAt: REMINDER, syncVersion: null }).where(eq(projects.id, old.id))
    await syncAll(phone, tablet)
    const done = await move()
    await addOnTablet()
    await syncAll(tablet, phone, bo)
    const rowOf = async ({ db }: Person) =>
      (
        await db
          .select()
          .from(projects)
          .where(and(eq(projects.name, "Ancien"), isNull(projects.deletedAt)))
      )[0]
    expect(await rowOf(phone)).toMatchObject({ id: old.id, spaceId: null })
    expect(await rowOf(bo)).toBeUndefined()
    await undoProjectMove(phone.db, done)
    await syncAll(phone, tablet, bo)
    expect(await rowOf(tablet)).toMatchObject({ id: old.id, parentId: listId, spaceId: null })
  })
})

describe("annuler le déplacement d’une seule tâche", () => {
  test("ramène l’étape et le fichier ajoutés sur l’ancienne, et la modification demandée avec le déplacement", async () => {
    const milk = await taskNamed(phone, "Lait")
    const done = await updateTask(phone.db, milk.id, { projectId: shared, title: "Lait entier" })
    await createSubtask(tablet.db, milk.id, "Demi-écrémé")
    await attach(tablet, milk.id, "ticket.pdf")
    await syncDevice(tablet)
    await syncDevice(phone)
    await syncDevice(bo)
    expect(await treeOf(bo)).toEqual(
      ["Lait entier / Demi-écrémé*", "Lait entier / ticket.pdf*", "Maison*", "Maison / Lait entier*"].sort(),
    )
    await restoreTask(phone.db, done)
    await expectEverywhere(EVERYTHING.filter((line) => !line.includes("Cadeau")))
    expect((await taskNamed(tablet, "Lait")).id).toBe(milk.id)
  })

  test("sortie d’une liste partagée, elle y retourne avec ce qui lui a été ajouté", async () => {
    const paint = await createTask(phone.db, { title: "Peindre", due: null, projectId: shared })
    await syncAll(phone, bo)
    const done = await updateTask(phone.db, paint.id, { projectId: null })
    const alone = await taskNamed(phone, "Peindre")
    await createSubtask(phone.db, alone.id, "Pinceau")
    await updateTask(phone.db, alone.id, { description: "En blanc", reminderAt: REMINDER })
    await restoreTask(phone.db, done)
    await syncAll(phone, tablet, bo)
    expect(await treeOf(bo)).toEqual(["Maison / Peindre*", "Maison*", "Peindre / Pinceau*"])
    expect(await taskNamed(bo, "Peindre")).toMatchObject({ id: paint.id, description: "En blanc", reminderAt: null })
    expect((await taskNamed(tablet, "Peindre")).reminderAt).toBe(REMINDER)
  })
})

test("une tâche reprise dans ma boîte de réception pendant l’attente n’apparaît qu’une fois", async () => {
  cutGroup(phone)
  await move()
  await updateTask(phone.db, (await taskNamed(phone, "Lait")).id, { projectId: null })
  await syncAll(phone, tablet)
  expect(await treeOf(tablet)).toEqual(["Courses", "Courses / Pain", "Lait", "Maison*"])
  reconnect(phone)
  await syncAll(phone, tablet)
  expect(await treeOf(tablet)).toEqual(["Lait", "Maison / Courses*", "Maison*", "Courses / Pain*"].sort())
})

describe("un partage ordinaire", () => {
  test("mon journal part dès que le groupe a la liste, sans attendre son délai", async () => {
    const access = serialAccess(phone.db)
    const { engine } = await openDevice((url, init) => relay.fetch(url, init), phone.masterKey, true, {
      access,
      upkeep: { settle: async () => [], maintain: async () => [] },
      pushDelays: { personalMs: 60_000, sharedMs: 1 },
    })
    await move()
    engine.pushSoon()
    for (let wait = 0; wait < 100 && (await countPendingRows(phone.db, space.id)) > 0; wait += 1) await Bun.sleep(10)
    await engine.stop()
    await syncDevice(tablet)
    expect(await treeOf(tablet)).toEqual(["Courses / Lait*", "Courses / Pain*", "Maison / Courses*", "Maison*"].sort())
  })

  test("aussi quand une synchronisation de mon journal est déjà en route", async () => {
    await move()
    const { promise: waiting, resolve: release } = Promise.withResolvers<void>()
    let held = false
    phone.fetch = async (url, init) => {
      const isMine = !(new Headers(init.headers).get("Authorization") ?? "").includes(space.id)
      if (isMine && !held) {
        held = true
        await waiting
      }
      return relay.fetch(url, init)
    }
    const mine = phone.engine.syncLog(PERSONAL_LOG)
    const group = phone.engine.syncLog(space.id)
    for (let wait = 0; wait < 100 && (await countPendingRows(phone.db, space.id)) > 0; wait += 1) await Bun.sleep(5)
    release()
    await Promise.all([mine, group])
    expect(await countPendingRows(phone.db, PERSONAL_LOG)).toBe(0)
  })
})
