import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mergeListCopies, repairMergedList, stampOf } from "@tickleaf/core"
import { attachments, type Db, projects, taskOverlays, tasks } from "@tickleaf/db"
import { and, eq, isNull } from "@tickleaf/db/orm"
import { createApi } from "../../../../server/src/app"
import { openStore, type Store } from "../../../../server/src/store"
import { addAttachment, createMemoryFileStore, removeAttachment } from "../files"
import { importMicrosoftAccount } from "../import"
import { createFakeGraph, createFamily, type FakeGraph, type FakeTask, fakeTask } from "../import/fake-graph"
import { sourceKey } from "../import/source-ids"
import { seedUpdateClock } from "../services/clock"
import { archiveProject, createProject, listProjects, removeProject } from "../services/projects"
import { createSection, removeSection } from "../services/sections"
import { createSubtask, createTask, deleteTask, listAllTasks, updateTask } from "../services/tasks"
import { type Device, openDevice, readableIn, SERVER_URL, syncDevice } from "../test-support/space-devices"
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
  test.each(["créée ici", "importée"])(
    "défaire puis refaire ne perd pas une tâche %s que j’étais seul à avoir",
    async (origin) => {
      const { anna, ben, mineId, sharedId } = await family()
      const before = await titlesIn(ben.db, sharedId)
      const task = await createTask(ben.db, { title: "Moutarde", due: null, projectId: mineId })
      const step = await createSubtask(ben.db, task.id, "Forte")
      if (origin === "importée") {
        const { source } = await taskIn(ben.db, mineId, "Pain")
        if (!source) throw new Error("Tâche sans source")
        for (const { id } of [task, step]) {
          const extra: Record<string, string> =
            id === task.id ? { ...source.extra } : { task: sourceKey(`seule-${task.id}`) }
          await ben.db
            .update(tasks)
            .set({ source: { ...source, id: `seule-${id}`, extra } })
            .where(eq(tasks.id, id))
        }
      }
      const { undo } = await mergeOwnCopy(ben.db, mineId, sharedId)
      await syncDevice(ben)
      await undoMerge(ben.db, undo)
      await syncDevice(ben)
      expect(await titlesIn(ben.db, sharedId)).toEqual(before)
      await mergeOwnCopy(ben.db, mineId, sharedId)
      await syncDevice(ben)
      await syncDevice(anna)
      for (const { db } of [anna, ben]) {
        expect(await titlesIn(db, sharedId)).toEqual([...before, "Moutarde"].sort())
        const { id } = await taskIn(db, sharedId, "Moutarde")
        const steps = (await listAllTasks(db)).filter(({ parentId }) => parentId === id)
        expect(steps.map(({ title }) => title)).toEqual(["Forte"])
      }
    },
  )

  test("défaire garde la date de la première lecture et rend les valeurs d’avant", async () => {
    const { ben, mineId, sharedId } = await family()
    const before = await taskIn(ben.db, sharedId, "Pain")
    const shared = async () => (await ben.db.select().from(tasks).where(eq(tasks.id, before.id)))[0]
    await updateTask(ben.db, (await taskIn(ben.db, mineId, "Pain")).id, { title: "Pain complet" })
    const { undo } = await mergeOwnCopy(ben.db, mineId, sharedId)
    const merged = await shared()
    expect(merged).toMatchObject({ title: "Pain complet", source: { mergedSince: expect.any(String) } })
    await undoMerge(ben.db, undo)
    const after = await shared()
    expect(after?.title).toBe("Pain")
    expect(after?.source?.mergedSince).toBe(before.source?.importedAt)
    if (!after) throw new Error("Tâche absente")
    expect(stampOf(after, "title")).toEqual(stampOf(before, "title"))
    // The undone title is still what Microsoft gave: my new title wins again.
    await mergeOwnCopy(ben.db, mineId, sharedId)
    expect((await shared())?.title).toBe("Pain complet")
  })

  test("une tâche rangée dans une autre liste partagée reste chez les deux, sans ce que j’y ai écrit", async () => {
    const { anna, ben, mineId, sharedId } = await family()
    const { db, masterKey } = ben
    const other = await createSpace(db, { name: "Amis", memberName: "Ben", serverUrl: SERVER_URL, masterKey })
    const list = await shareProject(db, (await createProject(db, "Pique-nique")).id, other.id)
    const before = await titlesIn(db, sharedId)
    await updateTask(db, (await taskIn(db, mineId, "Pain")).id, { projectId: list.id })
    await updateTask(db, (await taskIn(db, list.id, "Pain")).id, { title: "Pain pour les amis" })
    await mergeOwnCopy(db, mineId, sharedId)
    await syncDevice(ben)
    await syncDevice(anna)
    for (const one of [anna, ben]) expect(await titlesIn(one.db, sharedId)).toEqual(before)
    expect(await titlesIn(db, list.id)).toEqual(["Pain pour les amis"])
  })

  test.each([false, true])(
    "une tâche que j’ai déjà rangée dans la liste partagée y reste (changée par Anna : %p)",
    async (changed) => {
      const { ben, mineId, sharedId } = await family()
      const { db } = ben
      const others = (await titlesIn(db, sharedId)).filter((title) => title !== "Pain")
      if (changed) await updateTask(db, (await taskIn(db, sharedId, "Pain")).id, { description: "Sans gluten" })
      const bread = await taskIn(db, mineId, "Pain")
      await updateTask(db, bread.id, { title: "Pain aux noix", projectId: sharedId })
      await mergeOwnCopy(db, mineId, sharedId)
      const expected = changed ? ["Pain", "Pain aux noix"] : ["Pain aux noix"]
      expect(await titlesIn(db, sharedId)).toEqual([...others, ...expected].sort())
    },
  )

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

const SECRET = "SECRET"
const REMINDER = "2031-07-08"
const HOME = "Maison commune"
const PRIVATE = `${SECRET} liste`

/** Two people with one list in common at Microsoft; Ben also has a list of his own. */
function commonAndPrivateLists(): FakeGraph {
  const created = (minute: number) => ({ createdDateTime: new Date(Date.UTC(2026, 0, 5, 8, minute)).toISOString() })
  const common = (member: string): FakeTask[] =>
    ["Cadeau pour Marc", "Beurre", "Gâteau", "Ampoules", "Vis", "Lait", "Clous"].map((title, index) =>
      fakeTask(`${member}-${index}`, {
        title,
        ...created(index),
        isReminderOn: false,
        reminderDateTime: { dateTime: `${REMINDER}T08:00:00`, timeZone: "UTC" },
        checklistItems: ["Farine", "Œufs"].map((step, rank) => ({
          id: `${member}-${index}-${rank}`,
          displayName: `${step} ${title}`,
          isChecked: false,
          ...created(20 + index * 2 + rank),
        })),
      }),
    )
  // Added at Microsoft after Anna's import: her shared list does not have it.
  const surprise = fakeTask("ben-9", { title: `${SECRET} surprise`, ...created(38) })
  const own = ["Peinture", `${SECRET} dentiste`, `${SECRET} avocat`, `${SECRET} banque`].map((title, index) =>
    fakeTask(`own-${index}`, {
      title,
      ...created(40 + index),
      ...{ champInconnu: `${SECRET} champ` },
      checklistItems: ["un", "deux"].map((step, rank) => ({
        id: `own-${index}-${rank}`,
        displayName: rank === 0 && index === 0 ? "Rouleau" : `${SECRET} ${step}`,
        isChecked: false,
        ...created(45 + index * 2 + rank),
      })),
    }),
  )
  const listOf = (id: string, displayName: string, isShared: boolean, fields = {}) => ({
    id,
    displayName,
    isOwner: true,
    isShared,
    wellknownListName: "none",
    ...fields,
  })
  return createFakeGraph([
    { id: "anna", lists: [{ list: listOf("anna-home", HOME, true), tasks: common("anna") }] },
    {
      id: "ben",
      lists: [
        { list: listOf("ben-home", HOME, true), tasks: [...common("ben"), surprise] },
        { list: listOf("ben-own", PRIVATE, false, { champInconnu: `${SECRET} liste` }), tasks: own },
      ],
    },
  ])
}

/** As the first versions imported it, without the key of the list. */
async function forgetListKeys(db: Db): Promise<void> {
  for (const { id, source } of await db.select().from(projects)) {
    if (!source) continue
    const { list: _, ...extra } = source.extra ?? {}
    await db
      .update(projects)
      .set({ source: { ...source, extra } })
      .where(eq(projects.id, id))
  }
}

const file = (name: string, byte: number) => ({ name, contentType: "text/plain", bytes: new Uint8Array([byte]) })

async function stepOf(db: Db, title: string) {
  const step = (await listAllTasks(db)).find((task) => task.title === title && task.spaceId === null)
  if (!step) throw new Error(`Étape absente : ${title}`)
  return step
}

/** Everything that somebody can do without thinking that the others will read it. */
async function livePrivately({ db, access }: Device): Promise<void> {
  const [homeId, ownId] = [await listNamed(db, HOME, false), await listNamed(db, PRIVATE, false)]
  const files = createMemoryFileStore()

  const gift = await taskIn(db, homeId, "Cadeau pour Marc")
  await updateTask(db, gift.id, { projectId: ownId })
  await updateTask(db, gift.id, { title: `${SECRET} montre`, description: `${SECRET} note`, labels: [SECRET] })
  await updateTask(db, gift.id, { links: [{ url: `https://exemple.ch/${SECRET}`, title: SECRET, app: "" }] })
  await createSubtask(db, gift.id, `${SECRET} emballage`)
  await updateTask(db, (await stepOf(db, "Farine Cadeau pour Marc")).id, { title: `${SECRET} étape` })
  await deleteTask(db, (await stepOf(db, "Œufs Cadeau pour Marc")).id)
  await addAttachment(access, files, gift.id, file(`${SECRET}.txt`, 1))

  const bulbs = await taskIn(db, homeId, "Ampoules")
  await updateTask(db, bulbs.id, { projectId: ownId, description: `${SECRET} ampoules` })
  await deleteTask(db, bulbs.id)
  await updateTask(db, (await taskIn(db, homeId, "Vis")).id, { projectId: null, title: `${SECRET} vis` })

  const workshop = await createProject(db, `${SECRET} atelier`)
  const nails = await taskIn(db, homeId, "Clous")
  await updateTask(db, nails.id, { projectId: workshop.id, title: `${SECRET} clous` })
  await deleteTask(db, nails.id)
  await removeProject(db, workshop.id)
  await updateTask(db, (await taskIn(db, homeId, `${SECRET} surprise`)).id, { projectId: ownId })

  await updateTask(db, (await taskIn(db, ownId, "Peinture")).id, { projectId: homeId })
  await deleteTask(db, (await stepOf(db, `${SECRET} deux`)).id)
  const dentist = await taskIn(db, ownId, `${SECRET} dentiste`)
  await updateTask(db, dentist.id, { projectId: homeId })
  await deleteTask(db, dentist.id)

  const butter = await taskIn(db, homeId, "Beurre")
  await updateTask(db, butter.id, { title: `${SECRET} margarine`, description: `${SECRET} régime`, labels: [SECRET] })
  await deleteTask(db, butter.id)
  await deleteTask(db, (await createTask(db, { title: `${SECRET} brouillon`, due: null, projectId: homeId })).id)

  const cake = await taskIn(db, homeId, "Gâteau")
  await updateTask(db, cake.id, { reminderAt: `${REMINDER}T09:00:00.000Z`, focusDate: REMINDER })
  await updateTask(db, cake.id, { place: { latitude: 46, longitude: 6, radius: 100, label: SECRET } })
  const photo = await addAttachment(access, files, cake.id, file(`${SECRET} photo.txt`, 2))
  await removeAttachment(db, photo.id)

  await removeSection(db, (await createSection(db, homeId, `${SECRET} rayon`)).id)
  const archived = await createProject(db, `${SECRET} archives`, homeId)
  await createTask(db, { title: `${SECRET} vieux`, due: null, projectId: archived.id })
  await archiveProject(db, archived.id)
}

async function openCommonSpace(old: boolean) {
  graph = commonAndPrivateLists()
  const [anna, ben] = [await newDevice(), await newDevice()]
  await importFor(anna, "anna")
  await importFor(ben, "ben")
  if (old) for (const { db } of [anna, ben]) await forgetListKeys(db)
  const { db, masterKey } = anna
  const space = await createSpace(db, { name: "Famille", memberName: "Anna", serverUrl: SERVER_URL, masterKey })
  return { anna, ben, space }
}

for (const old of [false, true]) {
  describe(`ce que les autres peuvent lire, liste importée par ${old ? "une ancienne version" : "cette version"}`, () => {
    test("réunir ma copie n’envoie rien de ce que j’ai gardé pour moi", async () => {
      const { anna, ben, space } = await openCommonSpace(old)
      await shareProject(anna.db, await listNamed(anna.db, HOME, false), space.id)
      await syncDevice(anna)
      const { link } = await createInvite(anna.remote, space, { inviterName: "Anna" })
      await acceptInvite(ben.access, ben.remote, link, "Ben")
      await syncDevice(ben)
      await livePrivately(ben)
      const [mineId, sharedId] = [await listNamed(ben.db, HOME, false), await listNamed(ben.db, HOME, true)]
      await createTask(ben.db, {
        title: `${SECRET} fête`,
        due: null,
        projectId: (await createProject(ben.db, `${SECRET} sous-projet`, mineId)).id,
      })

      const { undo } = await mergeOwnCopy(ben.db, mineId, sharedId)
      await syncDevice(ben)
      expect(await leaksIn(ben, space)).toEqual([])
      await syncDevice(anna)
      const everyone = ["Ampoules", "Cadeau pour Marc", "Clous", "Gâteau", "Lait", "Peinture", "Vis"]
      for (const { db } of [anna, ben]) expect(await titlesIn(db, sharedId)).toEqual(everyone)
      const steps = (await listAllTasks(anna.db)).filter(({ parentId }) => parentId !== null).map(({ title }) => title)
      expect(steps).toEqual(expect.arrayContaining(["Farine Cadeau pour Marc", "Œufs Cadeau pour Marc"]))
      expect(steps).toEqual(expect.arrayContaining(["Farine Gâteau", "Œufs Gâteau", "Rouleau"]))

      const copy = await copyOf(anna.db, sharedId)
      expect(repairMergedList(copy)).toMatchObject({ patch: [], delete: [] })
      await importFor(ben, "ben")
      await syncDevice(ben)
      await undoMerge(ben.db, undo)
      await syncDevice(ben)
      expect(await leaksIn(ben, space)).toEqual([])
    })

    test("partager ma liste n’envoie rien de ce que j’ai gardé pour moi", async () => {
      const { ben } = await openCommonSpace(old)
      const { db, masterKey } = ben
      const space = await createSpace(db, { name: "Amis", memberName: "Ben", serverUrl: SERVER_URL, masterKey })
      await livePrivately(ben)
      const { id } = await shareProject(db, await listNamed(db, HOME, false), space.id)
      await syncDevice(ben)
      expect(await leaksIn(ben, space)).toEqual([])
      expect(await titlesIn(db, id)).toEqual(["Gâteau", "Lait", "Peinture"])

      await importFor(ben, "ben")
      await syncDevice(ben)
      expect(await leaksIn(ben, space)).toEqual([])
    })
  })
}

/** Around each private word that reached the log of the space, deleted rows and hidden fields included. */
async function leaksIn(device: Device, space: { key: string; serverUrl: string }): Promise<string[]> {
  const readable = await readableIn(device, space)
  expect(readable).toContain("Gâteau")
  return [...readable.matchAll(new RegExp(`.{0,160}(?:${SECRET}|${REMINDER}).{0,60}`, "g"))].map(([text]) => text)
}
