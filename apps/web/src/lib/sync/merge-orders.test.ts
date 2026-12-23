import { afterEach, beforeEach, describe, expect, setSystemTime, test } from "bun:test"
import { projects, type TaskRow, tasks } from "@tickleaf/db"
import { and, eq, isNull } from "@tickleaf/db/orm"
import { createMemoryFileStore } from "../files"
import { createFakeGraph, type FakeTask, fakeTask } from "../import/fake-graph"
import { importMicrosoftAccount } from "../import/index"
import { sourceKey } from "../import/source-ids"
import { seedUpdateClock } from "../services/clock"
import { createSubtask, deleteTask, listAllTasks, updateTask } from "../services/tasks"
import { acceptInvite, createInvite, createSpace, shareProject } from "../sharing"
import { mergeOwnCopy } from "../sharing/merge-copies"
import { type Device, openDevice, readableIn, SERVER_URL, syncDevice } from "../test-support/space-devices"
import { openTestRelay, type TestRelay } from "../test-support/sync-relay"

// Relatives who each import the same list, live with their copy, then bring the copies together in every order. The
// importer, the sharing and the relay are the real ones.

const HOME = "Maison"
const OWN = "Rien qu'à moi"

const day = (date: number, hour = 8) => new Date(Date.UTC(2026, 2, date, hour))

let relay: TestRelay

beforeEach(() => {
  relay = openTestRelay()
})
afterEach(() => {
  setSystemTime()
  seedUpdateClock(null)
  relay.store.close()
})

const newDevice = (masterKey?: Uint8Array) => openDevice((url, init) => relay.fetch(url, init), masterKey)

/** What happens in Tickleaf from now on happens on that day. */
function goTo(date: number): void {
  seedUpdateClock(null)
  setSystemTime(day(date))
}

function todoTask(title: string, minute: number): FakeTask {
  const created = (second: number) => new Date(Date.UTC(2026, 0, 5, 8, minute, second)).toISOString()
  return fakeTask(`t${minute}`, {
    title,
    createdDateTime: created(0),
    lastModifiedDateTime: created(0),
    checklistItems: [
      { id: `s${minute}`, displayName: `étape ${minute}`, isChecked: false, createdDateTime: created(1) },
    ],
  })
}

/** As one person sees them: nobody knows whether the others have the same identifiers. */
function seenBy(person: string, list: readonly FakeTask[]): FakeTask[] {
  return list.map((task) => ({
    ...task,
    id: `${person}-${task.id}`,
    checklistItems: task.checklistItems.map((step) => ({ ...step, id: `${person}-${step.id}` })),
  }))
}

type Account = { home: readonly FakeTask[]; own?: readonly FakeTask[] }

async function importInto({ access }: Device, person: string, { home, own = [] }: Account, date: number) {
  goTo(date)
  const listOf = (id: string, displayName: string, isShared: boolean) => ({
    ...{ id: `${person}-${id}`, displayName, isShared },
    ...{ isOwner: true, wellknownListName: "none" },
  })
  const graph = createFakeGraph([
    {
      id: person,
      lists: [
        { list: listOf("home", HOME, true), tasks: seenBy(person, home) },
        { list: listOf("own", OWN, false), tasks: seenBy(person, own) },
      ],
    },
  ])
  await importMicrosoftAccount({
    graphUrl: graph.url,
    fetch: graph.fetch,
    getAccessToken: graph.tokensFor(person),
    access,
    files: createMemoryFileStore(),
    timeZone: "Europe/Zurich",
    now: day(date),
  })
}

async function listOf({ db }: Device, name: string, isShared: boolean) {
  const rows = await db.select().from(projects).where(isNull(projects.deletedAt))
  const list = rows.find((one) => one.name === name && (one.spaceId !== null) === isShared)
  if (!list) throw new Error(`Liste absente : ${name}`)
  return list
}

async function taskIn(device: Device, list: string, title: string): Promise<TaskRow> {
  const { id } = await listOf(device, list, false)
  const [task] = await device.db
    .select()
    .from(tasks)
    .where(and(eq(tasks.projectId, id), eq(tasks.title, title), isNull(tasks.deletedAt)))
  if (!task) throw new Error(`Tâche absente : ${title}`)
  return task
}

/** Living tasks with their note, and their steps. */
async function sharedList(device: Device): Promise<string[]> {
  const { id } = await listOf(device, HOME, true)
  const all = await listAllTasks(device.db)
  return all
    .filter(({ projectId }) => projectId === id)
    .map((task) => {
      const steps = all.filter(({ parentId }) => parentId === task.id).map(({ title }) => title)
      return `${task.title}|${task.description}|${steps.sort()}`
    })
    .sort()
}

const mergeInto = async (device: Device) =>
  mergeOwnCopy(device.db, (await listOf(device, HOME, false)).id, (await listOf(device, HOME, true)).id)

async function syncAll(devices: readonly Device[]): Promise<void> {
  for (let round = 0; round < 3; round += 1) for (const device of devices) await syncDevice(device)
}

async function openSpace([owner, ...others]: readonly Device[]) {
  if (!owner) throw new Error("personne")
  const { db, masterKey } = owner
  const space = await createSpace(db, { name: "Famille", memberName: "0", serverUrl: SERVER_URL, masterKey })
  await shareProject(db, (await listOf(owner, HOME, false)).id, space.id)
  await syncDevice(owner)
  for (const [index, device] of others.entries()) {
    const { link } = await createInvite(owner.remote, space, { inviterName: "0" })
    await acceptInvite(device.access, device.remote, link, `${index + 1}`)
  }
  await syncAll([owner, ...others])
  return space
}

/** The first one shares. `known` of the others merge in turn, the rest without seeing each other. */
async function bringTogether(devices: readonly Device[], known: number) {
  const others = devices.slice(1)
  const space = await openSpace(devices)
  for (const device of others.slice(0, known)) {
    await mergeInto(device)
    await syncAll(devices)
  }
  for (const device of others.slice(known)) await mergeInto(device)
  await syncAll(devices)
  return space
}

function ordersOf<Item>(items: readonly Item[]): Item[][] {
  if (items.length <= 1) return [[...items]]
  return items.flatMap((item, index) =>
    ordersOf([...items.slice(0, index), ...items.slice(index + 1)]).map((rest) => [item, ...rest]),
  )
}

type Person = "bo" | "cléo" | "ève"

/** Everybody ends with the same right list, whoever shares, whoever comes next, at once or not. */
function inEveryOrder(
  what: string,
  people: readonly Person[],
  live: (devices: Record<Person, Device>) => Promise<unknown>,
  expected: readonly string[],
): void {
  for (const order of ordersOf(people)) {
    for (let known = 0; known < order.length - 1; known += 1) {
      const manner = known === 0 ? "tous au même moment" : `${known} d'abord, puis les autres`
      test(`${what} : ${order.join(", ")}, ${manner}`, async () => {
        const devices = { bo: await newDevice(), cléo: await newDevice(), ève: await newDevice() }
        await live(devices)
        goTo(25)
        const family = order.map((person) => devices[person])
        await bringTogether(family, known)
        for (const device of family) expect(await sharedList(device)).toEqual([...expected])
      })
    }
  }
}

const bread = todoTask("Pain", 1)
const milk = todoTask("Lait", 2)
const gift = todoTask("Cadeau", 3)
const newMilk = { ...milk, title: "Lait entier", lastModifiedDateTime: day(8).toISOString() }
const PEOPLE = ["bo", "cléo", "ève"] as const

describe("une tâche rangée dans la liste depuis une liste privée", () => {
  async function live({ bo, cléo, ève }: Record<Person, Device>) {
    await importInto(bo, "bo", { home: [bread], own: [gift] }, 4)
    await updateTask(bo.db, (await taskIn(bo, OWN, "Cadeau")).id, { projectId: (await listOf(bo, HOME, false)).id })
    await importInto(cléo, "cléo", { home: [bread] }, 8)
    await importInto(ève, "ève", { home: [bread] }, 12)
  }
  inEveryOrder("elle reste", PEOPLE, live, ["Cadeau||étape 3", "Pain||étape 1"])

  test("elle ne dit pas de quelle liste elle vient, et un nouvel import la laisse là où elle est", async () => {
    const [bo, cléo, ève] = [await newDevice(), await newDevice(), await newDevice()]
    await live({ bo, cléo, ève })
    goTo(20)
    const family = [cléo, bo, ève]
    const space = await bringTogether(family, 1)
    const expected = ["Cadeau||étape 3", "Pain||étape 1"]
    const ownKey = sourceKey("bo-own")
    const phone = await newDevice(bo.masterKey)
    await syncAll([...family, phone])
    const account = { home: [bread], own: [{ ...gift, lastModifiedDateTime: day(21).toISOString() }] }
    for (const [device, date] of [
      [bo, 22],
      [phone, 23],
      [bo, 24],
    ] as const) {
      await importInto(device, "bo", account, date)
      await syncAll([...family, phone])
      for (const one of [...family, phone]) expect(await sharedList(one)).toEqual(expected)
      const mine = (await listAllTasks(device.db)).filter(({ spaceId }) => spaceId === null)
      expect(mine.map(({ title }) => title)).toEqual([])
    }
    expect(await readableIn(bo, space)).not.toContain(ownKey)
  })

  test("elle ne le dit pas non plus quand sa liste est partagée, ou qu'elle est rangée après", async () => {
    const [bo, cléo] = [await newDevice(), await newDevice()]
    const cake = todoTask("Gâteau", 4)
    await importInto(bo, "bo", { home: [bread], own: [gift, cake] }, 4)
    await importInto(cléo, "cléo", { home: [bread] }, 8)
    await updateTask(bo.db, (await taskIn(bo, OWN, "Cadeau")).id, { projectId: (await listOf(bo, HOME, false)).id })
    goTo(20)
    const space = await openSpace([bo, cléo])
    await updateTask(bo.db, (await taskIn(bo, OWN, "Gâteau")).id, { projectId: (await listOf(bo, HOME, true)).id })
    await mergeInto(cléo)
    await syncAll([bo, cléo])
    await importInto(bo, "bo", { home: [bread], own: [gift, cake] }, 22)
    await syncAll([bo, cléo])
    for (const one of [bo, cléo]) {
      expect(await sharedList(one)).toEqual(["Cadeau||étape 3", "Gâteau||étape 4", "Pain||étape 1"])
    }
    expect(await readableIn(bo, space)).not.toContain(sourceKey("bo-own"))
  })
})

describe("une tâche supprimée ici, puis changée dans To Do", () => {
  async function writeAndDelete(device: Device) {
    const { id } = await taskIn(device, HOME, "Lait")
    goTo(6)
    await updateTask(device.db, id, { title: "Lait de Bo", description: "note de Bo" })
    await createSubtask(device.db, id, "étape de Bo")
    goTo(7)
    await deleteTask(device.db, id)
  }

  inEveryOrder(
    "elle revient sans ce que Bo y avait écrit, avec ce que Cléo a écrit",
    PEOPLE,
    async ({ bo, cléo, ève }) => {
      await importInto(cléo, "cléo", { home: [bread, milk] }, 4)
      await updateTask(cléo.db, (await taskIn(cléo, HOME, "Lait")).id, { description: "note de Cléo" })
      await importInto(bo, "bo", { home: [bread, milk] }, 5)
      await writeAndDelete(bo)
      await importInto(ève, "ève", { home: [bread, newMilk] }, 9)
    },
    ["Lait entier|note de Cléo|étape 2", "Pain||étape 1"],
  )

  inEveryOrder(
    "supprimée ensuite là-bas aussi, elle ne revient pas",
    PEOPLE,
    async ({ bo, cléo, ève }) => {
      await importInto(bo, "bo", { home: [bread, milk] }, 5)
      await writeAndDelete(bo)
      await importInto(cléo, "cléo", { home: [bread, newMilk] }, 9)
      await importInto(ève, "ève", { home: [bread] }, 12)
    },
    ["Pain||étape 1"],
  )
})

describe("une étape supprimée ici, qu'un proche lit ensuite cochée ou décochée", () => {
  const [step] = milk.checklistItems
  const milkWith = (isChecked: boolean, date: number) => ({
    ...milk,
    lastModifiedDateTime: day(date).toISOString(),
    checklistItems: [{ ...step, isChecked, ...(isChecked ? { checkedDateTime: day(date).toISOString() } : {}) }],
  })

  for (const [action, before, after] of [
    ["cochée", milk, milkWith(true, 6)],
    ["décochée", milkWith(true, 3), milkWith(false, 6)],
  ] as const) {
    inEveryOrder(
      `${action} avant la suppression, elle reste supprimée`,
      PEOPLE,
      async ({ bo, cléo, ève }) => {
        await importInto(cléo, "cléo", { home: [bread, before as FakeTask] }, 4)
        await importInto(bo, "bo", { home: [bread, before as FakeTask] }, 5)
        goTo(7)
        const { id } = await taskIn(bo, HOME, "Lait")
        const own = (await listAllTasks(bo.db)).find(({ parentId }) => parentId === id)
        if (!own) throw new Error("Étape absente")
        await deleteTask(bo.db, own.id)
        await importInto(ève, "ève", { home: [bread, after as FakeTask] }, 9)
      },
      ["Lait||", "Pain||étape 1"],
    )
  }
})

describe("une étape ajoutée puis supprimée avec sa tâche, dans la liste partagée", () => {
  test("elle ne revient pas avec la tâche, qu'un proche apporte changée ou que l'import la ramène", async () => {
    for (const isImported of [false, true]) {
      const [bo, cléo] = [await newDevice(), await newDevice()]
      await importInto(bo, "bo", { home: [bread, milk] }, 4)
      await importInto(cléo, "cléo", { home: [bread, newMilk] }, 9)
      goTo(5)
      await openSpace([bo, cléo])
      goTo(6)
      const { id } = await listOf(bo, HOME, true)
      const task = (await listAllTasks(bo.db)).find(({ projectId, title }) => projectId === id && title === "Lait")
      if (!task) throw new Error("Tâche absente")
      await createSubtask(bo.db, task.id, "étape de Bo")
      goTo(7)
      await deleteTask(bo.db, task.id)
      if (isImported) await importInto(bo, "bo", { home: [bread, newMilk] }, 10)
      goTo(12)
      await syncAll([bo, cléo])
      await mergeInto(cléo)
      await syncAll([bo, cléo])
      for (const one of [bo, cléo]) expect(await sharedList(one)).toEqual(["Lait entier||étape 2", "Pain||étape 1"])
    }
  })
})

describe("importer de nouveau une liste partagée où un proche a apporté une tâche", () => {
  const more = { id: "s5", displayName: "étape 5", isChecked: false, createdDateTime: day(5).toISOString() }
  const later = [{ ...bread, checklistItems: [...bread.checklistItems, more] }, milk]

  async function broughtByBo() {
    const [ana, bo] = [await newDevice(), await newDevice()]
    await importInto(ana, "ana", { home: [bread] }, 4)
    await importInto(bo, "bo", { home: later }, 8)
    goTo(10)
    await openSpace([ana, bo])
    await mergeInto(bo)
    await syncAll([ana, bo])
    return { ana, bo, phone: await newDevice(ana.masterKey) }
  }
  const once = ["Lait||étape 2", "Pain||étape 1,étape 5"]

  test("ni la tâche ni l'étape ne sont doublées, sur aucun appareil, chaque fois", async () => {
    const { ana, bo, phone } = await broughtByBo()
    const everyone = [ana, bo, phone]
    await syncAll(everyone)
    for (const [device, person, date] of [
      [ana, "ana", 12],
      [phone, "ana", 13],
      [bo, "bo", 14],
      [ana, "ana", 15],
    ] as const) {
      await importInto(device, person, { home: later }, date)
      expect(await sharedList(device)).toEqual(once)
      await syncAll(everyone)
      for (const one of everyone) expect(await sharedList(one)).toEqual(once)
    }
    const before = await ana.db.select().from(tasks)
    await importInto(ana, "ana", { home: later }, 16)
    expect(await ana.db.select().from(tasks)).toEqual(before)
  })

  test("deux appareils qui importent sans se voir n'en font pas deux", async () => {
    const { ana, bo, phone } = await broughtByBo()
    await syncAll([ana, phone])
    await importInto(ana, "ana", { home: later }, 12)
    await importInto(phone, "ana", { home: later }, 13)
    await syncAll([ana, phone, bo])
    for (const one of [ana, phone, bo]) expect(await sharedList(one)).toEqual(once)
  })

  test("elle suit ensuite Microsoft, changement et suppression compris", async () => {
    const { ana, bo } = await broughtByBo()
    await importInto(ana, "ana", { home: later }, 11)
    const changed = { ...newMilk, lastModifiedDateTime: day(11, 20).toISOString() }
    await importInto(ana, "ana", { home: [bread, changed] }, 12)
    expect(await sharedList(ana)).toEqual(["Lait entier||étape 2", "Pain||étape 1"])
    await importInto(ana, "ana", { home: [bread] }, 13)
    await syncAll([ana, bo])
    for (const one of [ana, bo]) expect(await sharedList(one)).toEqual(["Pain||étape 1"])
  })

  test("partie de To Do avant que l'import suivant l'ait vue, elle disparaît chez tous", async () => {
    const { ana, bo } = await broughtByBo()
    await importInto(ana, "ana", { home: [bread] }, 12)
    await syncAll([ana, bo])
    for (const one of [ana, bo]) expect(await sharedList(one)).toEqual(["Pain||étape 1"])
  })

  test("supprimée dans la liste partagée, elle ne revient pas", async () => {
    const { ana, bo } = await broughtByBo()
    const rows = await listAllTasks(ana.db)
    goTo(11)
    await deleteTask(ana.db, rows.find(({ title }) => title === "Lait")?.id ?? "")
    await importInto(ana, "ana", { home: later }, 12)
    await syncAll([ana, bo])
    for (const one of [ana, bo]) expect(await sharedList(one)).toEqual(["Pain||étape 1,étape 5"])
  })
})
