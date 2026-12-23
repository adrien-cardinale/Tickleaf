import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mergeListCopies } from "@tickleaf/core"
import { attachments, type Db, projects, taskOverlays, tasks } from "@tickleaf/db"
import { and, eq, isNull } from "@tickleaf/db/orm"
import { createApi } from "../../../../server/src/app"
import { openStore, type Store } from "../../../../server/src/store"
import { addAttachment, createMemoryFileStore } from "../files"
import { importMicrosoftAccount } from "../import"
import { createFakeGraph, createFamily, type FakeGraph } from "../import/fake-graph"
import { seedUpdateClock } from "../services/clock"
import { createProject, listProjects } from "../services/projects"
import { deleteTask, listAllTasks, updateTask } from "../services/tasks"
import { type Device, openDevice, SERVER_URL, syncDevice } from "../test-support/space-devices"
import {
  acceptInvite,
  createInvite,
  createSpace,
  doubtfulTasks,
  findOwnCopies,
  listSpaces,
  mergeOwnCopies,
  mergeOwnCopy,
  shareProject,
  undoMerge,
  undoMerges,
} from "./index"
import { readListCopy } from "./list-copies"

const COURSES = "🛒 Courses"
const HOUSE = "🏠 Maison"
const TODAY = new Date("2026-05-04T08:00:00Z")

let relay: Store
let graph: FakeGraph

beforeEach(() => {
  seedUpdateClock(null)
  relay = openStore(":memory:")
  graph = createFakeGraph(createFamily({ language: "fr", today: TODAY, sameIds: false }))
})

afterEach(() => {
  seedUpdateClock(null)
  relay.close()
})

async function importFor(device: Device, member: string): Promise<void> {
  const { url, fetch } = graph
  const { access } = device
  const getAccessToken = graph.tokensFor(member)
  await importMicrosoftAccount({
    graphUrl: url,
    fetch,
    getAccessToken,
    access,
    files: createMemoryFileStore(),
    timeZone: "Europe/Zurich",
    sleep: async () => {},
  })
}

async function newDevice(): Promise<Device> {
  const api = createApi({ store: relay })
  return openDevice(async (url, init) => api.request(url, init))
}

async function listNamed(db: Db, name: string, shared: boolean): Promise<string> {
  const list = (await listProjects(db)).find((one) => one.name === name && (one.spaceId !== null) === shared)
  if (!list) throw new Error(`Liste absente : ${name}`)
  return list.id
}

async function titlesIn(db: Db, projectId: string): Promise<string[]> {
  const rows = await listAllTasks(db)
  return rows
    .filter((task) => task.projectId === projectId)
    .map(({ title }) => title)
    .sort()
}

async function taskIn(db: Db, projectId: string, title: string) {
  const [task] = await db
    .select()
    .from(tasks)
    .where(and(eq(tasks.projectId, projectId), eq(tasks.title, title), isNull(tasks.deletedAt)))
  if (!task) throw new Error(`Tâche absente : ${title}`)
  return task
}

async function copyOf(db: Db, id: string) {
  const [project] = await db.select().from(projects).where(eq(projects.id, id))
  if (!project) throw new Error(`Liste absente : ${id}`)
  return readListCopy(db, project)
}

async function renameSomeTask(db: Db): Promise<void> {
  const task = await taskIn(db, await listNamed(db, COURSES, false), "Pain")
  await updateTask(db, task.id, { title: "Pain complet" })
}

/** Anna imports and shares the groceries; Ben imports the same list, then joins. */
async function family(
  beforeSharing: (db: Db) => Promise<unknown> = async () => {},
): Promise<{ anna: Device; ben: Device; mineId: string; sharedId: string }> {
  const [anna, ben] = [await newDevice(), await newDevice()]
  await importFor(anna, "anna")
  await importFor(ben, "ben")
  const { db, masterKey, remote } = anna
  await beforeSharing(db)
  const space = await createSpace(db, { name: "Famille", memberName: "Anna", serverUrl: SERVER_URL, masterKey })
  await shareProject(db, await listNamed(db, COURSES, false), space.id)
  await syncDevice(anna)
  const { link } = await createInvite(remote, space, { inviterName: "Anna" })
  await acceptInvite(ben.access, ben.remote, link, "Ben")
  await syncDevice(ben)
  const [mineId, sharedId] = [await listNamed(ben.db, COURSES, false), await listNamed(ben.db, COURSES, true)]
  return { anna, ben, mineId, sharedId }
}

describe("retrouver ma copie", () => {
  test("reconnaît la liste importée des deux côtés, et elle seule", async () => {
    const { ben, anna, mineId, sharedId } = await family()
    await createProject(ben.db, COURSES, null)
    expect(await findOwnCopies(ben.db)).toEqual([
      expect.objectContaining({ mineId, sharedId, mineName: COURSES, sharedName: COURSES, certain: true }),
    ])
    expect(await findOwnCopies(anna.db)).toEqual([])
  })
})

describe("réunir les deux listes", () => {
  test("ne double rien, ajoute ce que j’étais seul à avoir et retire ma copie", async () => {
    const { anna, ben, mineId, sharedId } = await family()
    const before = await titlesIn(ben.db, sharedId)
    await ben.db
      .update(tasks)
      .set({ title: "Lait d’avoine" })
      .where(eq(tasks.id, (await taskIn(ben.db, mineId, "Pain")).id))
    await mergeOwnCopy(ben.db, mineId, sharedId)
    await syncDevice(ben)
    await syncDevice(anna)
    for (const { db } of [anna, ben]) {
      const id = await listNamed(db, COURSES, true)
      expect(await titlesIn(db, id)).toHaveLength(before.length)
      const cake = await taskIn(db, id, "Gâteau d’anniversaire")
      const steps = (await listAllTasks(db)).filter(({ parentId }) => parentId === cake.id)
      expect(steps.map(({ title }) => title).sort()).toEqual(["Bougies", "Farine", "Œufs"])
    }
    expect((await listProjects(ben.db)).filter(({ name }) => name === COURSES)).toHaveLength(1)
    expect(await findOwnCopies(ben.db)).toEqual([])
  })

  test("écrit les valeurs et les horloges que donne le plan, telles quelles", async () => {
    const { ben, mineId, sharedId } = await family((db) => renameSomeTask(db))
    const [mine, shared] = [await copyOf(ben.db, mineId), await copyOf(ben.db, sharedId)]
    const plan = mergeListCopies(shared, mine)
    const patches = [...plan.patch, ...plan.delete]
    expect(patches.length).toBeGreaterThan(0)

    await mergeOwnCopy(ben.db, mineId, sharedId)

    const written = new Map((await copyOf(ben.db, sharedId)).tasks.map((task) => [task.id, task]))
    for (const { id, values, clocks } of patches) {
      expect(written.get(id)).toMatchObject(values)
      expect(written.get(id)?.clocks).toMatchObject(clocks)
    }
    for (const { id, clocks, source, deletedAt } of [...plan.create, ...plan.createDeleted]) {
      expect(written.get(id)).toMatchObject({ source, deletedAt })
      expect(written.get(id)?.clocks).toMatchObject(clocks)
    }
  })

  test("mon rappel, mon focus et mes fichiers suivent, sans rien montrer aux autres", async () => {
    const { anna, ben, mineId, sharedId } = await family()
    const mine = await taskIn(ben.db, mineId, "Gâteau d’anniversaire")
    await updateTask(ben.db, mine.id, { reminderAt: "2026-05-05T08:00:00.000Z", focusDate: "2026-05-05" })
    await addAttachment(ben.access, createMemoryFileStore(), mine.id, {
      name: "photo.txt",
      contentType: "text/plain",
      bytes: new Uint8Array([1, 2]),
    })
    await mergeOwnCopy(ben.db, mineId, sharedId)
    const merged = await taskIn(ben.db, sharedId, "Gâteau d’anniversaire")
    expect(merged).toMatchObject({ reminderAt: "2026-05-05T08:00:00.000Z", focusDate: "2026-05-05" })
    const [overlay] = await ben.db.select().from(taskOverlays).where(eq(taskOverlays.id, merged.id))
    expect(overlay).toMatchObject({ focusDate: "2026-05-05", deletedAt: null })
    const files = await ben.db
      .select()
      .from(attachments)
      .where(and(eq(attachments.taskId, merged.id), isNull(attachments.deletedAt)))
    expect(files.map(({ name }) => name).sort()).toEqual(["photo.txt", "recette.png"])
    await syncDevice(ben)
    await syncDevice(anna)
    expect(await taskIn(anna.db, sharedId, "Gâteau d’anniversaire")).toMatchObject({
      reminderAt: null,
      focusDate: null,
    })
  })

  test("une tâche que j’avais rangée ailleurs reste dans la liste partagée et à sa place chez moi", async () => {
    const { ben, mineId, sharedId } = await family()
    const elsewhere = await createProject(ben.db, "À moi", null)
    const bread = await taskIn(ben.db, mineId, "Pain")
    await updateTask(ben.db, bread.id, { projectId: elsewhere.id })
    await importFor(ben, "ben")
    await mergeOwnCopy(ben.db, mineId, sharedId)
    expect(await titlesIn(ben.db, sharedId)).toContain("Pain")
    expect(await titlesIn(ben.db, elsewhere.id)).toEqual(["Pain"])
  })

  test("s’annule, puis se refait", async () => {
    const { ben, mineId, sharedId } = await family()
    const [mineBefore, sharedBefore] = [await titlesIn(ben.db, mineId), await titlesIn(ben.db, sharedId)]
    const { undo } = await mergeOwnCopy(ben.db, mineId, sharedId)
    expect(await titlesIn(ben.db, mineId)).toEqual([])
    await undoMerge(ben.db, undo)
    expect(await titlesIn(ben.db, mineId)).toEqual(mineBefore)
    expect(await titlesIn(ben.db, sharedId)).toEqual(sharedBefore)
    await mergeOwnCopy(ben.db, mineId, sharedId)
    expect(await titlesIn(ben.db, sharedId)).toEqual(sharedBefore)
  })

  test("réunit plusieurs listes d’un coup, et s’annule d’un coup", async () => {
    const { anna, ben } = await family()
    const [space] = await listSpaces(anna.db)
    await shareProject(anna.db, await listNamed(anna.db, HOUSE, false), space?.id ?? "")
    await syncDevice(anna)
    await syncDevice(ben)
    const copies = await findOwnCopies(ben.db)
    expect(copies.map(({ mineName }) => mineName).sort()).toEqual([HOUSE, COURSES].sort())
    const mine = await Promise.all(copies.map(({ mineId }) => titlesIn(ben.db, mineId)))
    const shared = await Promise.all(copies.map(({ sharedId }) => titlesIn(ben.db, sharedId)))

    const results = await mergeOwnCopies(ben.db, copies)
    expect(await findOwnCopies(ben.db)).toEqual([])
    await undoMerges(
      ben.db,
      results.map(({ undo }) => undo),
    )
    expect(await findOwnCopies(ben.db)).toHaveLength(2)
    expect(await Promise.all(copies.map(({ mineId }) => titlesIn(ben.db, mineId)))).toEqual(mine)
    expect(await Promise.all(copies.map(({ sharedId }) => titlesIn(ben.db, sharedId)))).toEqual(shared)
  })

  test("ne réunit rien si une des listes n’est plus là", async () => {
    const { ben, mineId, sharedId } = await family()
    const requests = [
      { mineId, sharedId },
      { mineId: "disparue", sharedId },
    ]
    await expect(mergeOwnCopies(ben.db, requests)).rejects.toThrow()
    expect(await findOwnCopies(ben.db)).toHaveLength(1)
  })

  test("annuler garde ce qu’un proche a changé depuis", async () => {
    const { ben, mineId, sharedId } = await family()
    const mine = await taskIn(ben.db, mineId, "Pain")
    await updateTask(ben.db, mine.id, { title: "Pain complet" })
    const { undo } = await mergeOwnCopy(ben.db, mineId, sharedId)
    const shared = await taskIn(ben.db, sharedId, "Pain complet")
    await updateTask(ben.db, shared.id, { title: "Pain de seigle", priority: 1 })
    await undoMerge(ben.db, undo)
    expect(await titlesIn(ben.db, sharedId)).toContain("Pain de seigle")
    expect(await titlesIn(ben.db, mineId)).toContain("Pain complet")
  })

  test("un sous-projet rangé sous ma copie devient une liste à part", async () => {
    const { ben, mineId, sharedId } = await family()
    const child = await createProject(ben.db, "Fêtes", mineId)
    const { undo } = await mergeOwnCopy(ben.db, mineId, sharedId)
    const parentOf = async () => (await ben.db.select().from(projects).where(eq(projects.id, child.id)))[0]?.parentId
    expect(await parentOf()).toBeNull()
    await undoMerge(ben.db, undo)
    expect(await parentOf()).toBe(mineId)
  })

  test("deux tâches douteuses que je dis identiques n’en font qu’une", async () => {
    const { ben, mineId, sharedId } = await family()
    const doubtful = await doubtfulTasks(ben.db, mineId, sharedId)
    const count = (await titlesIn(ben.db, sharedId)).length
    await mergeOwnCopy(ben.db, mineId, sharedId, { same: doubtful })
    expect(await titlesIn(ben.db, sharedId)).toHaveLength(count)
  })

  test("ce que j’ai supprimé dans ma copie disparaît pour tous", async () => {
    const { ben, mineId, sharedId } = await family()
    await deleteTask(ben.db, (await taskIn(ben.db, mineId, "Pain")).id)
    await mergeOwnCopy(ben.db, mineId, sharedId)
    expect(await titlesIn(ben.db, sharedId)).not.toContain("Pain")
  })

  test("ce qui était supprimé avant le partage ne revient pas avec ma copie", async () => {
    const { ben, mineId, sharedId } = await family(async (db) => {
      await deleteTask(db, (await taskIn(db, await listNamed(db, COURSES, false), "Pain")).id)
    })
    expect(await titlesIn(ben.db, mineId)).toContain("Pain")
    await mergeOwnCopy(ben.db, mineId, sharedId)
    expect(await titlesIn(ben.db, sharedId)).not.toContain("Pain")
  })
})
