import { beforeEach, describe, expect, test } from "bun:test"
import { applyMergePlan, type ListCopy, mergeListCopies, repairMergedList } from "@tickleaf/core"
import { type Db, projects, tasks } from "@tickleaf/db"
import { eq, isNull } from "@tickleaf/db/orm"
import { createMemoryFileStore } from "../files"
import { seedUpdateClock, touched } from "../services/clock"
import { updateTask } from "../services/tasks"
import type { FetchLike } from "../sync/sync-client"
import { createMemoryDb, directAccess } from "../test-support/memory-db"
import { createFakeGraph, type FakeGraph, type FakeTask, fakeTask } from "./fake-graph"
import { type ImportOptions, importMicrosoftAccount } from "./index"

const HOME_ID = "AAMkHome=="
const EMPTY = { project: null, create: [], createDeleted: [], patch: [], delete: [] }

let anna: Db
let ben: Db

beforeEach(async () => {
  seedUpdateClock(null)
  anna = await createMemoryDb()
  ben = await createMemoryDb()
})

const day = (date: number) => new Date(Date.UTC(2026, 2, date))

function graphOf(home: FakeTask[]): FakeGraph {
  const list = { id: HOME_ID, displayName: "Maison", isOwner: true, isShared: true, wellknownListName: "none" }
  return createFakeGraph([{ id: "anna", lists: [{ list, tasks: home }] }], { maxPageSize: 2 })
}

const numbered = (count: number) =>
  Array.from({ length: count }, (_, index) => {
    const createdDateTime = new Date(Date.UTC(2026, 0, 5, 8, index)).toISOString()
    return fakeTask(`t${index}`, { title: `tâche ${index}`, createdDateTime, lastModifiedDateTime: createdDateTime })
  })

function read(db: Db, graph: FakeGraph, date: number, options: Partial<ImportOptions> = {}) {
  return importMicrosoftAccount({
    graphUrl: graph.url,
    fetch: graph.fetch,
    getAccessToken: graph.tokensFor("anna"),
    access: directAccess(db),
    files: createMemoryFileStore(),
    timeZone: "Europe/Zurich",
    sleep: async () => {},
    now: day(date),
    ...options,
  })
}

/** Answers that this address no longer exists, as Microsoft sometimes does. */
function refusing(graph: FakeGraph, pattern: RegExp): FetchLike {
  return async (url, init) =>
    pattern.test(url)
      ? Response.json({ error: { code: "ErrorItemNotFound" } }, { status: 404 })
      : graph.fetch(url, init)
}

async function copyOf(db: Db): Promise<ListCopy> {
  const [project] = await db.select().from(projects).where(isNull(projects.deletedAt))
  if (!project) throw new Error("liste absente")
  return { project, tasks: await db.select().from(tasks), sections: [] }
}

const livingTitles = ({ tasks: rows }: ListCopy) =>
  rows
    .filter(({ deletedAt }) => deletedAt === null)
    .map(({ title }) => title)
    .sort()

async function merged(shared: Db, mine: Db): Promise<ListCopy> {
  const copy = await copyOf(shared)
  return applyMergePlan(copy, mergeListCopies(copy, await copyOf(mine)))
}

/** As the app does it: each written row takes a date of its own, later than its clocks. */
async function save(db: Db, { project, tasks: rows }: ListCopy): Promise<void> {
  const known = new Set((await db.select({ id: tasks.id }).from(tasks)).map(({ id }) => id))
  const { source, clocks, updatedAt } = project
  await db.update(projects).set({ source, clocks, updatedAt }).where(eq(projects.id, project.id))
  for (const { id, ...merged } of rows) {
    const row = { ...merged, ...touched() }
    if (known.has(id)) await db.update(tasks).set(row).where(eq(tasks.id, id))
    else await db.insert(tasks).values({ id, ...row })
  }
}

describe("copies importées puis fusionnées", () => {
  test("une lecture partielle ne fait rien passer pour supprimé", async () => {
    const home = numbered(5)
    await read(anna, graphOf(home), 5)
    const graph = graphOf(home)
    await read(ben, graph, 8, { fetch: refusing(graph, /skiptoken/) })
    expect((await copyOf(ben)).tasks.length).toBeLessThan(5)
    expect((await copyOf(ben)).project.source).toMatchObject({ fullReadAt: null })
    const all = home.map(({ title }) => title)
    for (const result of [await merged(anna, ben), await merged(ben, anna)]) {
      expect(livingTitles(result)).toEqual(all as string[])
      expect(repairMergedList(result)).toMatchObject(EMPTY)
    }
  })

  test("une lecture partielle garde la date de la dernière lecture complète", async () => {
    const graph = graphOf(numbered(5))
    await read(ben, graph, 5)
    await read(ben, graph, 8, { fetch: refusing(graph, /skiptoken/) })
    expect((await copyOf(ben)).project.source).toMatchObject({
      importedAt: day(8).toISOString(),
      fullReadAt: day(5).toISOString(),
    })
    await read(ben, graph, 9)
    expect((await copyOf(ben)).project.source?.fullReadAt).toBeUndefined()
  })

  test("un import interrompu ne fait rien passer pour supprimé", async () => {
    const home = numbered(700)
    await read(anna, graphOf(home), 5)
    const controller = new AbortController()
    const stopped = read(ben, graphOf(home), 8, {
      signal: controller.signal,
      onProgress: ({ phase, ...progress }) => {
        if (phase === "saving" && "done" in progress && progress.done === 500) controller.abort()
      },
    })
    await expect(stopped).rejects.toMatchObject({ kind: "cancelled" })
    expect(livingTitles(await merged(anna, ben))).toHaveLength(700)
  })

  test("des étapes illisibles ne passent pas pour supprimées", async () => {
    const steps = [{ id: "s1", displayName: "Farine", createdDateTime: "2026-01-05T08:01:00Z", isChecked: false }]
    const home = [fakeTask("t1", { title: "Gâteau", checklistItems: steps })]
    await read(anna, graphOf(home), 5)
    const graph = graphOf(home)
    graph.behavior.expansion = "ignored"
    graph.behavior.supportsBatch = false
    await read(ben, graph, 8, { fetch: refusing(graph, /checklistItems/) })
    expect((await copyOf(ben)).tasks.map(({ source }) => source?.fullReadAt)).toEqual([null])
    expect(livingTitles(await merged(anna, ben))).toEqual(["Farine", "Gâteau"])
    expect(livingTitles(await merged(ben, anna))).toEqual(["Farine", "Gâteau"])
  })

  test("ce que Microsoft n'a plus disparaît, sauf si l'un des proches y a travaillé", async () => {
    const home = numbered(3)
    await read(anna, graphOf(home), 5)
    const [, worked] = (await copyOf(anna)).tasks
    await updateTask(anna, worked?.id ?? "", { description: "à garder" })
    await read(ben, graphOf(home.slice(0, 1)), 8)
    expect(livingTitles(await merged(anna, ben))).toEqual(["tâche 0", "tâche 1"])
  })

  test("une disparition vue par l'import ne l'emporte pas sur le travail d'un proche", async () => {
    const home = numbered(3)
    await read(anna, graphOf(home), 5)
    await read(ben, graphOf(home), 6)
    const [, worked] = (await copyOf(anna)).tasks
    await updateTask(anna, worked?.id ?? "", { description: "à garder" })
    seedUpdateClock(null)
    await read(ben, graphOf(home.slice(0, 1)), 400)
    expect(livingTitles(await copyOf(ben))).toEqual(["tâche 0"])
    expect(livingTitles(await merged(anna, ben))).toEqual(["tâche 0", "tâche 1"])
    expect(livingTitles(await merged(ben, anna))).toEqual(["tâche 0", "tâche 1"])
  })

  test("aucune date importée ne dépasse la lecture, et la position est le rang dans la liste", async () => {
    const home = numbered(4)
    const graph = graphOf(home)
    await read(anna, graph, 5)
    Object.assign(home[2] ?? {}, { title: "autre", lastModifiedDateTime: day(7).toISOString() })
    home.push(fakeTask("t9", { title: "neuve" }))
    await read(anna, graph, 8)
    for (const { source, clocks } of (await copyOf(anna)).tasks) {
      for (const clock of Object.values(clocks)) expect(clock <= (source?.importedAt ?? "")).toBe(true)
    }
    const places = (await copyOf(anna)).tasks.map(({ title, position }) => [title, position])
    expect(Object.fromEntries(places)).toEqual({ "tâche 0": 0, "tâche 1": 1, autre: 2, "tâche 3": 3, neuve: 4 })
  })

  test("importer de nouveau une liste fusionnée n'y supprime rien et garde le travail fait dans Tickleaf", async () => {
    const home = numbered(4)
    await read(anna, graphOf(home.slice(0, 2)), 5)
    await read(ben, graphOf(home), 8)
    const [, , , worked] = (await copyOf(ben)).tasks
    await updateTask(ben, worked?.id ?? "", { title: "à nous" })
    await save(anna, await merged(anna, ben))
    Object.assign(home[3] ?? {}, { title: "chez eux", lastModifiedDateTime: day(9).toISOString() })
    Object.assign(home[0] ?? {}, { title: "changée", lastModifiedDateTime: day(9).toISOString() })
    for (const date of [20, 21]) {
      // Repeated: what was edited must not pass for an imported value after the first time.
      const report = await read(anna, graphOf(home), date)
      expect(report.tasks).toMatchObject({ created: 0, deleted: 0 })
      const copy = await copyOf(anna)
      expect(livingTitles(copy)).toEqual(["changée", "tâche 1", "tâche 2", "à nous"])
      expect(repairMergedList(copy)).toMatchObject(EMPTY)
    }
  })

  test("un réglage que Microsoft ne donne pas compte encore après un nouvel import", async () => {
    const home = numbered(2)
    const graph = graphOf(home)
    await read(anna, graph, 5)
    const [first] = (await copyOf(anna)).tasks
    await updateTask(anna, first?.id ?? "", { assigneeId: "ben" })
    Object.assign(home[0] ?? {}, { title: "changée", lastModifiedDateTime: day(7).toISOString() })
    await read(anna, graph, 8)
    home.shift()
    await read(anna, graph, 10)
    expect(livingTitles(await copyOf(anna))).toEqual(["changée", "tâche 1"])
  })
})
