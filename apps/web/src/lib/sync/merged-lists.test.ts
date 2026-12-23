import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import type { ListCopy } from "@tickleaf/core"
import { type Db, projects, type TaskRow, tasks } from "@tickleaf/db"
import { and, eq, isNull } from "@tickleaf/db/orm"
import { createMemoryFileStore } from "../files"
import { createFakeGraph, type FakeTask, fakeTask } from "../import/fake-graph"
import { importMicrosoftAccount } from "../import/index"
import { seedUpdateClock } from "../services/clock"
import { createProject } from "../services/projects"
import { deleteTask, updateTask } from "../services/tasks"
import { acceptInvite, createInvite, createSpace, shareProject } from "../sharing"
import { mergeOwnCopy } from "../sharing/merge-copies"
import { type Device, openDevice, SERVER_URL, syncDevice, syncSpace } from "../test-support/space-devices"
import { openTestRelay, type TestRelay } from "../test-support/sync-relay"
import { noteMergedLists } from "./repair-merged-lists"
import type { SyncPayload } from "./sync-schemas"
import { readSyncSettings } from "./sync-settings"

// Relatives who each imported the same list, the sharing and the synchronization together, on the real relay.

const day = (date: number) => new Date(Date.UTC(2026, 2, date))

const SEEDS = Number(process.env.MERGE_SEEDS ?? 14)

let relay: TestRelay
let family: Device[]

beforeEach(() => {
  relay = openTestRelay()
})
afterEach(() => {
  seedUpdateClock(null)
  relay.store.close()
})

function sampleTasks(count: number): FakeTask[] {
  return Array.from({ length: count }, (_, index) => {
    const createdDateTime = new Date(Date.UTC(2026, 0, 5, 8, index)).toISOString()
    const checklistItems = [1, 2].map((step) => ({
      id: `s${index}-${step}`,
      displayName: `étape ${index}.${step}`,
      isChecked: false,
      createdDateTime: new Date(Date.UTC(2026, 0, 5, 9, index, step)).toISOString(),
    }))
    return fakeTask(`t${index}`, {
      title: `tâche ${index}`,
      createdDateTime,
      lastModifiedDateTime: createdDateTime,
      checklistItems: index % 2 === 0 ? checklistItems : [],
    })
  })
}

/** Each relative may see other identifiers for the same tasks: nobody knows. */
async function importInto({ access }: Device, member: string, home: FakeTask[], date: number): Promise<void> {
  const own = home.map((task) => ({
    ...task,
    id: `${member}${task.id}`,
    checklistItems: task.checklistItems?.map((step) => ({ ...step, id: `${member}${step.id}` })),
  }))
  const list = { id: `${member}-home`, displayName: "Maison", isOwner: true, isShared: true, wellknownListName: "none" }
  const graph = createFakeGraph([{ id: member, lists: [{ list, tasks: own }] }])
  seedUpdateClock(null)
  await importMicrosoftAccount({
    graphUrl: graph.url,
    fetch: graph.fetch,
    getAccessToken: graph.tokensFor(member),
    access,
    files: createMemoryFileStore(),
    timeZone: "Europe/Zurich",
    now: day(date),
  })
}

async function livingTask({ db }: Device, title: string): Promise<TaskRow> {
  const [task] = await db
    .select()
    .from(tasks)
    .where(and(eq(tasks.title, title), isNull(tasks.deletedAt)))
  if (!task) throw new Error(`Tâche absente : ${title}`)
  return task
}

async function readList(db: Db, isShared: boolean): Promise<ListCopy> {
  const rows = await db.select().from(projects).where(isNull(projects.deletedAt))
  const project = rows.find(({ name, spaceId }) => name === "Maison" && (spaceId !== null) === isShared)
  if (!project) throw new Error("liste absente")
  const all = (await db.select().from(tasks)).filter(({ spaceId }) => spaceId === project.spaceId)
  const own = new Set(all.filter(({ projectId }) => projectId === project.id).map(({ id }) => id))
  return { project, tasks: all.filter(({ id, parentId }) => own.has(id) || own.has(parentId ?? "")) }
}

async function mergeMyCopy({ access }: Device): Promise<void> {
  await access(async (db) => {
    const [shared, mine] = [await readList(db, true), await readList(db, false)]
    await mergeOwnCopy(db, mine.project.id, shared.project.id)
  })
}

/** The first one shares their list, the others join and keep their own copy. */
async function shareWithAll(): Promise<void> {
  const [ana, ...others] = family
  if (!ana) return
  const { db, masterKey } = ana
  const space = await createSpace(db, { name: "Famille", memberName: "Ana", serverUrl: SERVER_URL, masterKey })
  const { project } = await readList(db, false)
  await shareProject(db, project.id, space.id)
  await syncDevice(ana)
  for (const [index, device] of others.entries()) {
    const { link } = await createInvite(ana.remote, space, { inviterName: "Ana" })
    await acceptInvite(device.access, device.remote, link, `proche ${index}`)
  }
  await syncUntilQuiet()
}

const pushes = () => relay.requests.filter(({ method, path }) => method === "POST" && path.includes("/log")).length

/** The number of rounds in which somebody still had something to send. */
async function syncUntilQuiet(order: readonly Device[] = family): Promise<number> {
  for (let round = 0; round < 8; round += 1) {
    const before = pushes()
    for (const device of order) await syncDevice(device)
    if (pushes() === before) return round
  }
  throw new Error("Les appareils se répondent sans fin")
}

/**
 * What everybody must have in common: all but the place of each row in the log, and its own date: a row that differs by its
 * date alone teaches nothing, so it is not sent again.
 */
async function sharedRows({ db }: Device) {
  const { project, tasks: rows } = await readList(db, true)
  const common = rows
    .map((row) => ({ ...row, syncVersion: null, updatedAt: null }))
    .sort((a, b) => a.id.localeCompare(b.id))
  return { list: { ...project, syncVersion: null, updatedAt: null }, common }
}

async function livingTitles(device: Device): Promise<string[]> {
  const { common } = await sharedRows(device)
  return common
    .filter(({ deletedAt }) => deletedAt === null)
    .map(({ title }) => title)
    .sort()
}

async function expectSameEverywhere(): Promise<void> {
  const [first, ...others] = await Promise.all(family.map(sharedRows))
  for (const other of others) expect(other).toEqual(first as never)
}

function randomOf(seed: number): () => number {
  let state = seed * 2654435761
  return () => {
    state = (Math.imul(state ^ (state >>> 15), 2246822519) + 0x9e3779b9) | 0
    return ((state ^ (state >>> 13)) >>> 0) / 2 ** 32
  }
}

/** What each date finds at Microsoft: tasks leave over time, others come. */
function readingsOf(home: FakeTask[], random: () => number): Map<number, FakeTask[]> {
  const lives = home.map((task) => ({ task, from: random() < 0.25 ? 8 : 0, to: random() < 0.35 ? 10 : 99 }))
  return new Map(
    [4, 8, 12].map((date) => [
      date,
      lives.filter(({ from, to }) => from <= date && date <= to).map(({ task }) => task),
    ]),
  )
}

type Work = "noted" | "deleted"

/** A task and its steps have one name in common, so that each family of rows is worked on once at most. */
const familyName = (title: string) => title.replace(/^\D+/, "").replace(/\..*/, "")

/** The last reading decides, unless somebody worked on the task or on one of its steps. */
function rightTitles(readings: ReadonlyMap<number, FakeTask[]>, last: number, work: ReadonlyMap<string, Work>) {
  const everything = new Map([...readings.values()].flat().map((task) => [task.id, task]))
  const present = new Set(readings.get(last)?.map(({ id }) => id))
  const titles = [...everything.values()].flatMap(({ id, title, checklistItems }) => {
    const steps = checklistItems?.map(({ displayName }) => displayName ?? "") ?? []
    const isNoted = [title ?? "", ...steps].some((name) => work.get(name) === "noted")
    if (work.get(title ?? "") === "deleted" || !(present.has(id) || isNoted)) return []
    return [title ?? "", ...steps.filter((name) => work.get(name) !== "deleted")]
  })
  return titles.sort()
}

function pickOne<Item>(items: readonly Item[], random: () => number): Item | undefined {
  return items[Math.floor(random() * items.length)]
}

/** Each one writes on, or deletes, a task of the shared list and one of their own copy. */
async function workSomewhere(devices: readonly Device[], random: () => number): Promise<Map<string, Work>> {
  const work = new Map<string, Work>()
  for (const { db } of devices) {
    for (const isShared of [true, false]) {
      const used = new Set([...work.keys()].map(familyName))
      const { tasks: rows } = await readList(db, isShared)
      const task = pickOne(
        rows.filter(({ deletedAt, title }) => deletedAt === null && !used.has(familyName(title))),
        random,
      )
      if (!task) continue
      const kind = random() < 0.3 ? "deleted" : "noted"
      if (kind === "deleted") await deleteTask(db, task.id)
      else await updateTask(db, task.id, { description: "une note" })
      work.set(task.title, kind)
    }
  }
  return work
}

/** Bo still has a task that Cléo, who read the list later, no longer has: only a repair can tell. */
async function mergedAtOnce() {
  const [ana, bo, cleo] = (await openFamily()) as [Device, Device, Device]
  const [first, second] = sampleTasks(2) as [FakeTask, FakeTask]
  await importInto(ana, "a", [first], 4)
  await importInto(bo, "b", [first, second], 8)
  await importInto(cleo, "c", [first], 12)
  await shareWithAll()
  await mergeMyCopy(bo)
  await mergeMyCopy(cleo)
  return { ana, bo, cleo, home: [first] }
}

async function openFamily(size = 3): Promise<Device[]> {
  family = []
  for (let member = 0; member < size; member += 1) {
    family.push(await openDevice((url, init) => relay.fetch(url, init)))
  }
  return family
}

describe("deux proches fusionnent la même liste au même moment", () => {
  test("tous les appareils finissent pareils, sans doublon, et se taisent", async () => {
    const [ana, bo, cleo] = (await openFamily()) as [Device, Device, Device]
    const home = sampleTasks(6)
    await importInto(ana, "a", home.slice(0, 5), 5)
    await importInto(bo, "b", home, 8)
    // The last reading: task 1 has left Microsoft, and so has the second step of task 2.
    const later = home.filter((_, index) => index !== 1)
    later[1] = { ...later[1], checklistItems: later[1]?.checklistItems?.slice(0, 1) } as FakeTask
    await importInto(cleo, "c", later, 12)
    await shareWithAll()
    await updateTask(bo.db, (await livingTask(bo, "tâche 3")).id, { description: "note de Bo" })
    await updateTask(cleo.db, (await livingTask(cleo, "tâche 5")).id, { priority: 1 })

    await mergeMyCopy(bo)
    await mergeMyCopy(cleo)
    await syncUntilQuiet()

    await expectSameEverywhere()
    expect(await livingTitles(ana)).toEqual(
      [
        "tâche 0",
        "étape 0.1",
        "étape 0.2",
        "tâche 2",
        "étape 2.1",
        "tâche 3",
        "tâche 4",
        "étape 4.1",
        "étape 4.2",
        "tâche 5",
      ].sort(),
    )
  })

  for (let seed = 1; seed <= SEEDS; seed += 1) {
    test(`tirage ${seed} : la bonne liste partout, sans échange sans fin`, async () => {
      const random = randomOf(seed)
      const [ana, bo, cleo] = (await openFamily()) as [Device, Device, Device]
      const readings = readingsOf(sampleTasks(8), random)
      const dates = family.map(() => pickOne([4, 8, 12], random) ?? 4)
      for (const [index, device] of family.entries()) {
        const date = dates[index] ?? 4
        await importInto(device, `${index}`, readings.get(date) ?? [], date)
      }
      await shareWithAll()
      const work = await workSomewhere([bo, cleo], random)
      for (const device of [bo, cleo]) await mergeMyCopy(device)
      await syncUntilQuiet(random() < 0.5 ? [ana, bo, cleo] : [cleo, bo, ana])
      await expectSameEverywhere()
      expect(await livingTitles(ana)).toEqual(rightTitles(readings, Math.max(...dates), work))
    })
  }

  test("une réception interrompue n'empêche pas de remettre la liste en ordre", async () => {
    const { ana, bo, cleo } = await mergedAtOnce()
    const spaceId = (await readList(cleo.db, true)).project.spaceId ?? ""
    await syncDevice(bo)
    // What Cléo is about to miss has nothing to do with the list: only the first reception can have noted it.
    await shareProject(bo.db, (await createProject(bo.db, "Autre")).id, spaceId)
    await syncDevice(bo)
    const { fetch } = cleo
    let pages = 0
    cleo.fetch = (url, init) => {
      if (!url.includes("/api/log?")) return fetch(url, init)
      pages += 1
      if (pages > 1) return Promise.reject(new TypeError("coupure"))
      return fetch(url.replace(/limit=\d+/, "limit=1"), init)
    }
    await syncSpace(cleo, spaceId).catch(() => undefined)
    cleo.fetch = fetch
    expect(pages).toBe(2)
    expect((await readSyncSettings(cleo.db, spaceId)).repairs).toHaveLength(1)
    await syncDevice(cleo)
    expect(await livingTitles(cleo)).toEqual(["tâche 0", "étape 0.1", "étape 0.2"])
    expect((await readSyncSettings(cleo.db, spaceId)).repairs).toEqual([])
    await syncUntilQuiet([cleo, ana, bo])
    await expectSameEverywhere()
    expect(await livingTitles(cleo)).toEqual(["tâche 0", "étape 0.1", "étape 0.2"])
  })

  test("un nouvel import de la liste fusionnée n'y supprime rien, chez personne", async () => {
    const { ana, home } = await mergedAtOnce()
    await syncUntilQuiet()
    await importInto(ana, "a", home, 20)
    await syncUntilQuiet()
    await expectSameEverywhere()
    expect(await livingTitles(ana)).toEqual(["tâche 0", "étape 0.1", "étape 0.2"])
  })
})

describe("listes que personne n'a fusionnées", () => {
  test("rien n'est noté ni réécrit", async () => {
    const [ana, bo] = (await openFamily(2)) as [Device, Device]
    await importInto(ana, "a", sampleTasks(3), 5)
    await shareWithAll()
    await updateTask(ana.db, (await livingTask(ana, "tâche 1")).id, { description: "note" })
    await syncUntilQuiet()
    await expectSameEverywhere()
    const { project, tasks: rows } = await readList(bo.db, true)
    const { spaceId } = project
    const received = { projects: [{ id: project.id }], tasks: rows } as unknown as SyncPayload
    await noteMergedLists(bo.db, spaceId ?? "", [received])
    expect((await readSyncSettings(bo.db, spaceId)).repairs).toEqual([])
  })
})
