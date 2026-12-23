import { beforeEach, describe, expect, test } from "bun:test"
import type { Task } from "@tickleaf/core"
import { attachments, type Db, projects, taskOverlays, tasks } from "@tickleaf/db"
import { and, asc, eq, isNull } from "@tickleaf/db/orm"
import { generateMasterKey } from "../crypto/master-key"
import {
  addAttachment,
  createMemoryFileStore,
  FileError,
  type FileStore,
  readAttachment,
  removeAttachment,
} from "../files"
import { seedUpdateClock } from "../services/clock"
import { removeProject, renameProject } from "../services/projects"
import { deleteTask, updateTask } from "../services/tasks"
import { createSpace, shareProject } from "../sharing"
import type { DbAccess } from "../sync/sync-client"
import { createMemoryDb, directAccess } from "../test-support/memory-db"
import {
  createFakeGraph,
  createFamily,
  type FakeAccount,
  type FakeBehavior,
  type FakeGraph,
  type FakeTask,
  fakeFile,
  fakeTask,
} from "./fake-graph"
import { type ImportOptions, importMicrosoftAccount, type ListProgress } from "./index"

const INBOX_ID = "AAMk/inbox+1=="
const HOME_ID = "AAMkHome=="

let db: Db
let files: FileStore

beforeEach(async () => {
  seedUpdateClock(null)
  db = await createMemoryDb()
  files = createMemoryFileStore()
})

function account(inbox: FakeTask[], home: FakeTask[] = [], id = "anna"): FakeAccount {
  return {
    id,
    lists: [
      {
        list: { id: INBOX_ID, displayName: "Tasks", isOwner: true, isShared: false, wellknownListName: "defaultList" },
        tasks: inbox,
      },
      {
        list: { id: HOME_ID, displayName: "Home 🏠", isOwner: true, isShared: true, wellknownListName: "none" },
        tasks: home,
      },
    ],
  }
}

function graphOf(accounts: FakeAccount | FakeAccount[], behavior: Partial<FakeBehavior> = {}): FakeGraph {
  return createFakeGraph([accounts].flat(), behavior)
}

function run(graph: FakeGraph, options: Partial<ImportOptions> = {}, accountId = "anna") {
  return importMicrosoftAccount({
    graphUrl: graph.url,
    fetch: graph.fetch,
    getAccessToken: graph.tokensFor(accountId),
    access: directAccess(db),
    files,
    timeZone: "Europe/Zurich",
    sleep: async () => {},
    ...options,
  })
}

async function livingTasks(): Promise<Task[]> {
  return db.select().from(tasks).where(isNull(tasks.deletedAt)).orderBy(asc(tasks.position))
}

async function titled(title: string) {
  const [task] = await db.select().from(tasks).where(eq(tasks.title, title))
  if (!task) throw new Error(`Tâche absente : ${title}`)
  return task
}

function homeTasks(graph: FakeGraph): FakeTask[] {
  return graph.accounts.get("anna")?.lists[1]?.tasks ?? []
}

function changeAtMicrosoft(task: FakeTask | undefined, fields: Partial<FakeTask>) {
  Object.assign(task ?? {}, { lastModifiedDateTime: new Date(Date.now() + 1000).toISOString(), ...fields })
}

describe("premier import", () => {
  test("place chaque champ là où il doit aller", async () => {
    const task = fakeTask("t1", {
      title: " Vélo 🚲 ",
      importance: "high",
      categories: ["Rouge", "Santé"],
      body: { content: "a\r\nb", contentType: "text" },
      dueDateTime: { dateTime: "2026-03-09T23:00:00.0000000", timeZone: "UTC" },
      isReminderOn: true,
      reminderDateTime: { dateTime: "2026-03-10T09:30:00.0000000", timeZone: "W. Europe Standard Time" },
      recurrence: {
        pattern: { type: "weekly", interval: 2, daysOfWeek: ["thursday", "tuesday"], firstDayOfWeek: "sunday" },
        range: { type: "endDate", startDate: "2026-03-10", endDate: "2026-12-31" },
      },
      checklistItems: [
        { id: "s1", displayName: "Pneus", isChecked: true, checkedDateTime: "2026-01-07T10:00:00Z" },
        { id: "s2", displayName: "Freins", isChecked: false, createdDateTime: "2026-01-05T08:01:00Z" },
      ],
      linkedResources: [{ id: "l1", webUrl: "https://a.ch/", applicationName: "Mail", displayName: "Devis" }],
      attachments: [fakeFile("f1", "note.txt", "bonjour")],
    })
    const report = await run(graphOf(account([], [task])))
    const [project] = await db.select().from(projects)
    expect(project).toMatchObject({ name: "Home 🏠", source: { id: HOME_ID, shared: true, owned: true } })
    const row = await titled(" Vélo 🚲 ")
    expect(row).toMatchObject({
      description: "a\nb",
      due: "2026-03-10",
      dueTime: null,
      reminderAt: "2026-03-10T08:30:00.000Z",
      recurrence: { unit: "week", interval: 2, weekdays: [2, 4], weekStart: 0, until: "2026-12-31" },
      priority: 1,
      projectId: project?.id,
      completedAt: null,
      labels: ["Rouge", "Santé"],
      links: [{ url: "https://a.ch/", title: "Devis", app: "Mail" }],
      createdAt: "2026-01-05T08:00:00.123Z",
      syncVersion: null,
      spaceId: null,
      source: { provider: "microsoft-todo", id: "t1", updatedAt: "2026-01-06T09:30:00.765Z" },
    })
    const steps = (await livingTasks()).filter((candidate) => candidate.parentId === row.id)
    expect(steps.map(({ title, completedAt }) => [title, completedAt])).toEqual([
      ["Pneus", "2026-01-07T10:00:00.000Z"],
      ["Freins", null],
    ])
    const [file] = await db.select().from(attachments)
    expect(file).toMatchObject({ taskId: row.id, name: "note.txt", contentType: "text/plain", size: 7 })
    expect(file && new TextDecoder().decode((await readAttachment(files, file)) ?? undefined)).toBe("bonjour")
    expect(report).toMatchObject({
      complete: true,
      issues: [],
      lists: { read: 2, created: 1 },
      tasks: { read: 1, created: 1 },
      steps: { read: 2, created: 2 },
      files: { read: 1, created: 1, bytes: 7 },
    })
  })

  test("met la liste par défaut dans la boîte de réception, sauf si elle est partagée", async () => {
    const shared = account([fakeTask("t1", { title: "x" })])
    await run(graphOf(shared))
    expect((await titled("x")).projectId).toBeNull()
    const [inbox] = shared.lists
    if (inbox) inbox.list.isShared = true
    await run(graphOf(shared))
    const [project] = await db.select().from(projects).where(eq(projects.name, "Tasks"))
    expect((await titled("x")).projectId).toBe(project?.id ?? "")
  })

  test("garde l'ordre, les titres identiques et les titres vides", async () => {
    const titles = ["Lait", "Pain", "Lait", "", "Lait"]
    await run(graphOf(account(titles.map((title, index) => fakeTask(`t${index}`, { title })))))
    expect((await livingTasks()).map(({ title }) => title)).toEqual(titles)
  })

  test("compte les champs convertis ou perdus, avec la tâche concernée", async () => {
    const report = await run(
      graphOf(
        account([
          fakeTask("t1", { title: "a", importance: "low", status: "waitingOnOthers" }),
          fakeTask("t2", { title: "b", startDateTime: { dateTime: "2026-01-02T00:00:00", timeZone: "UTC" } }),
          fakeTask("t3", { title: "c", ...{ assignedTo: "x@y" } }),
        ]),
      ),
    )
    const found = report.issues.map(({ field, outcome, reason, items }) => [field, outcome, reason, items[0]?.title])
    expect(found).toEqual([
      ["importance", "converted", "lowImportance", "a"],
      ["status", "lost", "otherStatus", "a"],
      ["startDateTime", "lost", "startDate", "b"],
      ["assignedTo", "lost", "unknownField", "c"],
    ])
    expect((await titled("a")).source?.extra).toMatchObject({ importance: "low", status: "waitingOnOthers" })
    expect(report.fields.find(({ field }) => field === "title")).toMatchObject({ moved: 3, converted: 0, lost: 0 })
  })
})

describe("lecture malgré les défauts de Graph", () => {
  const people = Array.from({ length: 25 }, (_, index) => ({
    list: { id: `L${index}`, displayName: `Liste ${index}`, isOwner: true, isShared: false, wellknownListName: "none" },
    tasks: [
      fakeTask(`t${index}`, { title: `Tâche ${index}`, checklistItems: [{ id: "s", displayName: `é ${index}` }] }),
    ],
  }))
  const manyLists: FakeAccount = {
    id: "anna",
    lists: [
      {
        list: { id: "F", displayName: "Flagged", isOwner: true, isShared: false, wellknownListName: "flaggedEmails" },
        tasks: [],
      },
      ...people,
    ],
  }

  test.each<[string, Partial<FakeBehavior>]>([
    ["/lists ne donne que les courriels suivis", { hiddenLists: "allButFlagged" }],
    ["/lists oublie la page suivante", { hiddenLists: "afterFirstPage", maxPageSize: 10 }],
    ["$expand est ignoré", { expansion: "ignored" }],
    ["$expand est refusé", { expansion: "refused" }],
    ["$expand tait les listes vides", { expansion: "withoutEmpty" }],
    ["$batch n'existe pas", { expansion: "ignored", supportsBatch: false }],
    ["les pages sont petites", { maxPageSize: 3 }],
    ["Microsoft demande de patienter", { throttleEvery: 4, expansion: "ignored" }],
    ["le jeton expire en route", { tokenRequests: 7, expansion: "ignored" }],
    ["la connexion se coupe souvent", { disconnectEvery: 5, expansion: "ignored" }],
  ])("lit tout quand %s", async (_, behavior) => {
    const graph = graphOf(structuredClone(manyLists), behavior)
    const report = await run(graph)
    expect(report).toMatchObject({ complete: true, lists: { read: 26 }, tasks: { read: 25 }, steps: { read: 25 } })
    expect(await livingTasks()).toHaveLength(50)
    expect(graph.maxConcurrent).toBeLessThanOrEqual(4)
  })

  test("ne prend pas pour vides les étapes qu'une page n'a pas données", async () => {
    const full = fakeTask("a", { title: "a", checklistItems: [{ id: "s", displayName: "étape" }] })
    const graph = graphOf(account([full]), { expansion: "ignored" })
    const withoutSteps: typeof graph.fetch = async (url, init) => {
      const response = await graph.fetch(url, init)
      if (!url.includes("$expand")) return response
      const body = (await response.json()) as { value: object[] }
      return Response.json({ value: [{ ...body.value[0], id: "b", checklistItems: [] }, ...body.value] })
    }
    await run(graph, { fetch: withoutSteps })
    expect((await livingTasks()).map(({ title }) => title)).toContain("étape")
  })

  test("ouvre les fichiers donnés d'une seule des deux façons", async () => {
    for (const way of ["valueOnly", "jsonOnly"] as const) {
      const task = fakeTask(way, { title: way, attachments: [fakeFile("f", "a.txt", "é")] })
      expect((await run(graphOf(account([task]), { files: way }))).files.created).toBe(1)
    }
  })

  test("signale un fichier illisible, puis le reprend à l'import suivant", async () => {
    const task = fakeTask("t", {
      title: "x",
      attachments: [fakeFile("f1", "a.txt", "a"), fakeFile("f2", "b.txt", "b")],
    })
    const graph = graphOf(account([task]))
    const broken: typeof graph.fetch = async (url, init) =>
      url.includes("/attachments/f2") ? new Response("", { status: 404 }) : graph.fetch(url, init)
    const first = await run(graph, { fetch: broken })
    expect(first.complete).toBe(false)
    expect(first.issues).toMatchObject([{ reason: "fileUnreadable", items: [{ title: "x", value: "b.txt" }] }])
    const second = await run(graph)
    expect(second).toMatchObject({ complete: true, files: { read: 2, created: 1, unchanged: 1 } })
    expect((await db.select().from(attachments)).map(({ name }) => name).sort()).toEqual(["a.txt", "b.txt"])
  })

  test("n'envoie jamais le jeton à un autre serveur", async () => {
    const graph = graphOf(account([fakeTask("t", { title: "x" })]))
    const hosts = new Set<string>()
    const redirected: typeof graph.fetch = async (url, init) => {
      hosts.add(new URL(url).host)
      const response = await graph.fetch(url, init)
      if (!url.includes("/tasks") || url.includes("skip")) return response
      const body = (await response.json()) as object
      return Response.json({ ...body, "@odata.nextLink": "https://pirate.example/v1.0/me/todo/lists?skip=1" })
    }
    await run(graph, { fetch: redirected })
    expect([...hosts]).toEqual(["graph.fake"])
  })
})

describe("échecs", () => {
  test("dit que la connexion est à refaire quand le jeton est toujours refusé", async () => {
    const graph = graphOf(account([]))
    await expect(run(graph, { getAccessToken: async () => "faux" })).rejects.toMatchObject({ kind: "unauthorized" })
  })

  test("abandonne quand Microsoft reste injoignable, sans rien avoir écrit", async () => {
    const graph = graphOf(account([fakeTask("t", { title: "x" })]))
    const offline = async () => {
      throw new TypeError("Failed to fetch")
    }
    await expect(run(graph, { fetch: offline })).rejects.toMatchObject({ kind: "network" })
    expect(await livingTasks()).toEqual([])
  })

  test("s'arrête quand on annule, puis reprend sans doublon", async () => {
    const many = Array.from({ length: 1200 }, (_, index) => fakeTask(`t${index}`, { title: `${index}` }))
    const graph = graphOf(account(many))
    const controller = new AbortController()
    const stopped = run(graph, {
      signal: controller.signal,
      onProgress: (progress) => {
        if (progress.phase === "saving" && progress.done === 500) controller.abort()
      },
    })
    await expect(stopped).rejects.toMatchObject({ kind: "cancelled" })
    expect(await livingTasks()).toHaveLength(500)
    const report = await run(graph)
    expect(report.tasks).toMatchObject({ created: 700, unchanged: 500 })
    expect((await livingTasks()).map(({ title }) => title)).toEqual(many.map((_, index) => `${index}`))
  })
})

describe("nouvel import", () => {
  test("ne change rien quand rien n'a changé", async () => {
    const graph = createFakeGraph(createFamily())
    await run(graph)
    const before = await db.select().from(tasks)
    const report = await run(graph)
    expect(await db.select().from(tasks)).toEqual(before)
    expect(report.tasks).toMatchObject({ created: 0, updated: 0, deleted: 0 })
    expect(report.files).toMatchObject({ created: 0, unchanged: 1 })
  })

  test("suit ce qui a changé chez Microsoft et garde ce qui a changé dans Tickleaf", async () => {
    const graph = graphOf(account([], [fakeTask("t1", { title: "Avant" }), fakeTask("t2", { title: "Autre" })]))
    await run(graph)
    const row = await titled("Avant")
    await updateTask(db, row.id, { title: "À moi" })
    // Les versions qui tiennent les horloges des champs les écrivent ainsi.
    const [edited] = await db.select().from(tasks).where(eq(tasks.id, row.id))
    await db
      .update(tasks)
      .set({ clocks: { title: edited?.updatedAt ?? "" } })
      .where(eq(tasks.id, row.id))
    for (const categories of [["un"], ["deux"]]) {
      changeAtMicrosoft(homeTasks(graph)[0], { title: "Chez eux", categories })
      const report = await run(graph)
      expect(await titled("À moi")).toMatchObject({ labels: categories, syncVersion: null })
      expect(report.kept).toMatchObject([{ title: "À moi", fields: ["title"], reason: "changedInTickleaf" }])
    }
    expect(await livingTasks()).toHaveLength(2)
  })

  for (const [name, clocksOf] of [
    ["sans horloges", () => ({})],
    ["modifiée par une version sans horloges", (updatedAt: string) => ({ "*": updatedAt })],
  ] as const) {
    test(`${name}, garde toute la tâche modifiée dans Tickleaf`, async () => {
      const graph = graphOf(account([], [fakeTask("t1", { title: "Avant" })]))
      await run(graph)
      const { id } = await titled("Avant")
      await updateTask(db, id, { due: "2030-01-01" })
      const [edited] = await db.select().from(tasks).where(eq(tasks.id, id))
      // As received from such a version: a local edit always sets the clocks.
      const received = { clocks: clocksOf(edited?.updatedAt ?? ""), syncVersion: 1 }
      await db.update(tasks).set(received).where(eq(tasks.id, id))
      changeAtMicrosoft(homeTasks(graph)[0], { title: "Chez eux" })
      await run(graph)
      expect(await livingTasks()).toMatchObject([{ title: "Avant", due: "2030-01-01" }])
    })
  }

  test("suit un champ et garde l'autre, modifié dans Tickleaf", async () => {
    const graph = graphOf(account([], [fakeTask("t1", { title: "Avant" })]))
    await run(graph)
    await updateTask(db, (await titled("Avant")).id, { due: "2030-01-01" })
    changeAtMicrosoft(homeTasks(graph)[0], { title: "Chez eux" })
    await run(graph)
    expect(await livingTasks()).toMatchObject([{ title: "Chez eux", due: "2030-01-01" }])
  })

  test("met à jour les étapes ajoutées, cochées et supprimées", async () => {
    const steps = ["a", "b", "c"].map((id) => ({ id, displayName: id, isChecked: false }))
    const graph = graphOf(account([], [fakeTask("t1", { title: "x", checklistItems: steps })]))
    await run(graph)
    changeAtMicrosoft(homeTasks(graph)[0], {
      checklistItems: [
        { id: "a", displayName: "a2", isChecked: true, checkedDateTime: "2026-02-01T00:00:00Z" },
        { id: "c", displayName: "c", isChecked: false },
        { id: "d", displayName: "d", isChecked: false },
      ],
    })
    const report = await run(graph)
    const found = (await livingTasks()).filter(({ parentId }) => parentId !== null)
    expect(found.map(({ title, completedAt }) => [title, completedAt !== null])).toEqual([
      ["a2", true],
      ["c", false],
      ["d", false],
    ])
    expect(report.steps).toMatchObject({ created: 1, updated: 1, unchanged: 1, deleted: 1 })
  })

  test("supprime ce que Microsoft confirme avoir supprimé, sauf les tâches retouchées", async () => {
    const graph = graphOf(
      account(
        [fakeTask("t0", { title: "reste" })],
        ["a", "b", "c"].map((id) => fakeTask(id, { title: id })),
      ),
    )
    await run(graph)
    await updateTask(db, (await titled("b")).id, { priority: 2 })
    homeTasks(graph).splice(0, 2)
    const report = await run(graph)
    expect((await livingTasks()).map(({ title }) => title)).toEqual(["reste", "b", "c"])
    expect(report.tasks.deleted).toBe(1)
    expect(report.kept).toMatchObject([{ title: "b", reason: "changedInTickleaf" }])
  })

  test("ne supprime pas une tâche ou une liste simplement oubliée par une réponse", async () => {
    const graph = graphOf(account([fakeTask("t0", { title: "a" })], [fakeTask("t1", { title: "b" })]))
    await run(graph)
    const forgetful: typeof graph.fetch = async (url, init) => {
      const response = await graph.fetch(url, init)
      if (!/lists(\?|\/delta)/.test(url)) return response
      const body = (await response.json()) as { value: { id: string }[] }
      return Response.json({ value: body.value.filter(({ id }) => id !== HOME_ID) })
    }
    const report = await run(graph, { fetch: forgetful })
    expect(report).toMatchObject({ lists: { read: 2, deleted: 0 }, tasks: { read: 2, deleted: 0 } })
    expect(await livingTasks()).toHaveLength(2)
  })

  test("supprime une liste supprimée, et renomme une liste renommée", async () => {
    const graph = graphOf(account([fakeTask("t0", { title: "a" })], [fakeTask("t1", { title: "b" })]))
    await run(graph)
    const lists = graph.accounts.get("anna")?.lists ?? []
    if (lists[1]) lists[1].list.displayName = "Maison"
    await run(graph)
    expect((await db.select().from(projects))[0]?.name).toBe("Maison")
    lists.pop()
    const report = await run(graph)
    expect(report).toMatchObject({ lists: { deleted: 1 }, tasks: { deleted: 1 } })
    expect((await db.select().from(projects))[0]?.deletedAt).not.toBeNull()
  })

  test("ne touche pas à ce qui vient d'un autre compte", async () => {
    const other: FakeAccount = {
      id: "ben",
      lists: [
        {
          list: {
            id: "ben-inbox",
            displayName: "Tasks",
            isOwner: true,
            isShared: false,
            wellknownListName: "defaultList",
          },
          tasks: [fakeTask("ben-1", { title: "de Ben" })],
        },
      ],
    }
    const graph = graphOf([account([fakeTask("t0", { title: "a" })], [fakeTask("t1", { title: "b" })]), other])
    await run(graph)
    await run(graph, {}, "ben")
    expect((await livingTasks()).map(({ title }) => title)).toEqual(["a", "b", "de Ben"])
  })

  test("ne vide pas Tickleaf quand le compte paraît vide", async () => {
    const graph = graphOf(account([fakeTask("t0", { title: "a" })], [fakeTask("t1", { title: "b" })]))
    await run(graph)
    for (const list of graph.accounts.get("anna")?.lists ?? []) list.tasks = []
    const report = await run(graph)
    expect(await livingTasks()).toHaveLength(2)
    expect(report.kept).toMatchObject([{ reason: "accountLooksEmpty", value: "2" }])
  })

  test("laisse supprimé ce qui l'a été dans Tickleaf, sauf si Microsoft l'a changé depuis", async () => {
    const graph = graphOf(account([], [fakeTask("t1", { title: "a" }), fakeTask("t2", { title: "b" })]))
    await run(graph)
    for (const title of ["a", "b"]) await deleteTask(db, (await titled(title)).id)
    changeAtMicrosoft(homeTasks(graph)[1], { title: "b2" })
    const report = await run(graph)
    expect((await livingTasks()).map(({ title }) => title)).toEqual(["b2"])
    expect(report.kept).toMatchObject([{ title: "a", reason: "deletedInTickleaf" }])
    await run(graph, { restoreDeleted: true })
    expect((await livingTasks()).map(({ title }) => title)).toEqual(["a", "b2"])
  })

  test("ne ramène pas une liste supprimée dans Tickleaf", async () => {
    const graph = graphOf(account([], [fakeTask("t1", { title: "a" })]))
    await run(graph)
    const [project] = await db.select().from(projects)
    await removeProject(db, project?.id ?? "")
    homeTasks(graph).push(fakeTask("t2", { title: "nouvelle" }))
    const report = await run(graph)
    expect(await livingTasks()).toMatchObject([{ title: "a", projectId: null }])
    expect(report.kept).toMatchObject([{ title: "nouvelle", reason: "listRemovedInTickleaf" }])
  })

  test("garde le nom donné à la liste dans Tickleaf", async () => {
    const graph = graphOf(account([]))
    await run(graph)
    const [project] = await db.select().from(projects)
    await renameProject(db, project?.id ?? "", "Chez nous")
    for (let count = 0; count < 2; count += 1) await run(graph)
    expect((await db.select().from(projects))[0]?.name).toBe("Chez nous")
  })

  test("suit une tâche déplacée d'une liste à l'autre avec ses changements", async () => {
    const graph = graphOf(account([], [fakeTask("t1", { title: "a", createdDateTime: "2026-01-01T01:02:03.456Z" })]))
    await run(graph)
    const { id } = await titled("a")
    await updateTask(db, id, { description: "ma note" })
    const [moved] = homeTasks(graph).splice(0, 1)
    if (moved) graph.accounts.get("anna")?.lists[0]?.tasks.push({ ...moved, id: "t1-bis" })
    await run(graph)
    expect(await livingTasks()).toMatchObject([{ id, title: "a", description: "ma note", source: { id: "t1-bis" } }])
  })
})

describe("fichiers", () => {
  const DATED = { lastModifiedDateTime: "2026-01-04T10:00:00Z" }

  function withFiles(...found: ReturnType<typeof fakeFile>[]): FakeGraph {
    return graphOf(account([], [fakeTask("t1", { title: "a", attachments: found })]))
  }

  function fileRows() {
    return db.select().from(attachments).orderBy(asc(attachments.position))
  }

  function countingAccess() {
    const calls = { count: 0 }
    const access: DbAccess = (task) => {
      calls.count += 1
      return directAccess(db)(task)
    }
    return { access, calls }
  }

  test("retire un fichier supprimé et ajoute un nouveau", async () => {
    const graph = withFiles(fakeFile("f1", "1", "un"))
    await run(graph)
    changeAtMicrosoft(homeTasks(graph)[0], { attachments: [fakeFile("f2", "2", "deux")] })
    const report = await run(graph)
    const living = (await fileRows()).filter(({ deletedAt }) => deletedAt === null)
    expect(living.map(({ name }) => name)).toEqual(["2"])
    expect(report.files).toMatchObject({ created: 1, deleted: 1 })
  })

  test("n'ajoute ni ne télécharge deux fois un fichier, même quand sa tâche change de liste", async () => {
    const graph = withFiles({ ...fakeFile("f1", "1", "un"), ...DATED }, { ...fakeFile("f2", "1", "un"), ...DATED })
    await run(graph)
    const before = await fileRows()
    expect(before.map(({ createdAt }) => createdAt)).toEqual(["2026-01-04T10:00:00.000Z", "2026-01-04T10:00:00.000Z"])
    const [moved] = homeTasks(graph).splice(0, 1)
    if (!moved) throw new Error("tâche absente")
    const attachmentsThere = moved.attachments.map((file) => ({ ...file, id: `${file.id}-bis` }))
    graph.accounts.get("anna")?.lists[0]?.tasks.push({ ...moved, id: "t1-bis", attachments: attachmentsThere })
    graph.requests.length = 0
    const report = await run(graph)
    expect(await fileRows()).toEqual(before)
    expect(graph.requests.filter((request) => request.includes("$value"))).toEqual([])
    expect(report.files).toMatchObject({ created: 0, unchanged: 2, deleted: 0 })
  })

  test("laisse supprimé un fichier retiré dans Tickleaf, sauf si on demande de tout ramener", async () => {
    const graph = withFiles(fakeFile("f1", "1", "un"))
    await run(graph)
    const [file] = await fileRows()
    await removeAttachment(db, file?.id ?? "")
    await run(graph)
    expect((await fileRows())[0]?.deletedAt).not.toBeNull()
    await run(graph, { restoreDeleted: true })
    expect(await fileRows()).toMatchObject([{ id: file?.id, deletedAt: null }])
  })

  test("retélécharge le contenu effacé d'une tâche supprimée qui revient", async () => {
    const graph = withFiles(fakeFile("f1", "1", "un"))
    await run(graph)
    await deleteTask(db, (await titled("a")).id)
    const [file] = await fileRows()
    if (!file) throw new Error("fichier absent")
    await files.delete(file.sha256)
    changeAtMicrosoft(homeTasks(graph)[0], { title: "a" })
    await run(graph)
    expect(await fileRows()).toHaveLength(1)
    expect(await readAttachment(files, file)).toEqual(new TextEncoder().encode("un"))
  })

  test("enregistre beaucoup de fichiers en peu de transactions", async () => {
    const many = Array.from({ length: 300 }, (_, index) =>
      fakeTask(`t${index}`, {
        title: `${index}`,
        attachments: [fakeFile("f", `${index}.txt`, `contenu ${index % 10}`)],
      }),
    )
    const { access, calls } = countingAccess()
    const report = await run(graphOf(account(many)), { access })
    expect(report.files.created).toBe(300)
    expect(await fileRows()).toHaveLength(300)
    expect(calls.count).toBeLessThan(15)
  })

  test("s'arrête de télécharger quand l'appareil est plein, et le dit", async () => {
    const many = Array.from({ length: 120 }, (_, index) => fakeFile(`f${index}`, `${index}.txt`, `${index}`))
    const graph = withFiles(...many)
    const full: FileStore = { ...files, put: () => Promise.reject(new FileError("storage-full")) }
    const report = await run(graph, { files: full })
    expect(graph.requests.filter((request) => request.includes("$value"))).toHaveLength(50)
    expect(report).toMatchObject({ complete: false, files: { created: 0, read: 120 }, tasks: { created: 1 } })
    expect(report.issues[0]).toMatchObject({ reason: "fileNotSaved" })
    expect(report.issues[0]?.items).toHaveLength(120)
    expect((await run(graph)).files.created).toBe(120)
  })

  test("garde une tâche supprimée chez Microsoft à laquelle un fichier a été ajouté ici", async () => {
    const graph = graphOf(account([fakeTask("t0", { title: "reste" })], [fakeTask("t1", { title: "a" })]))
    await run(graph)
    const file = { name: "n", contentType: "", bytes: new Uint8Array([1]) }
    await addAttachment(directAccess(db), files, (await titled("a")).id, file)
    homeTasks(graph).pop()
    await run(graph)
    expect((await livingTasks()).map(({ title }) => title)).toEqual(["reste", "a"])
  })
})

describe("liste partagée après l'import", () => {
  const DATED = { lastModifiedDateTime: "2026-01-04T10:00:00Z" }
  const REMINDER = { isReminderOn: true, reminderDateTime: { dateTime: "2026-05-01T08:00:00", timeZone: "UTC" } }

  async function share(): Promise<string> {
    const [project] = await db.select().from(projects).where(isNull(projects.deletedAt))
    const space = await createSpace(db, {
      masterKey: generateMasterKey(),
      name: "Famille",
      memberName: "Anna",
      serverUrl: "https://relais.test",
    })
    return (await shareProject(db, project?.id ?? "", space.id)).id
  }

  function sharedAccount() {
    const steps = ["Œufs", "Farine"].map((displayName) => ({ id: displayName, displayName, isChecked: false }))
    const cake = {
      title: "Gâteau",
      checklistItems: steps,
      attachments: [{ ...fakeFile("f", "r.txt", "un"), ...DATED }],
    }
    return graphOf(
      account(
        [fakeTask("t0", { title: "reste" })],
        [fakeTask("t1", { ...cake, ...REMINDER }), fakeTask("t2", { title: "Lait" })],
      ),
    )
  }

  async function sharedTitles() {
    const rows = await db.select().from(tasks).where(isNull(tasks.deletedAt)).orderBy(asc(tasks.position))
    return rows.filter(({ spaceId }) => spaceId !== null).map(({ title }) => title)
  }

  test("ne double ni les tâches, ni les étapes, ni les fichiers", async () => {
    const graph = sharedAccount()
    await run(graph)
    await share()
    const before = [await db.select().from(tasks), await db.select().from(attachments)]
    const report = await run(graph)
    expect([await db.select().from(tasks), await db.select().from(attachments)]).toEqual(before)
    expect(report).toMatchObject({ tasks: { created: 0 }, steps: { created: 0 }, files: { created: 0, deleted: 0 } })
  })

  test("suit encore Microsoft : ajouts, changements et suppressions", async () => {
    const graph = sharedAccount()
    await run(graph)
    const projectId = await share()
    changeAtMicrosoft(homeTasks(graph)[0], { title: "Tarte", attachments: [] })
    homeTasks(graph).splice(1, 1, fakeTask("t3", { title: "Beurre" }))
    const report = await run(graph)
    expect((await sharedTitles()).sort()).toEqual(["Beurre", "Farine", "Tarte", "Œufs"])
    expect(await titled("Beurre")).toMatchObject({ projectId, spaceId: expect.any(String) })
    expect(report).toMatchObject({ tasks: { created: 1, updated: 1, deleted: 1 }, files: { deleted: 1 }, kept: [] })
  })

  test("garde ce qui a changé après le partage, rappel personnel compris", async () => {
    const graph = sharedAccount()
    await run(graph)
    await share()
    const { id } = await db
      .select()
      .from(tasks)
      .where(and(eq(tasks.title, "Gâteau"), isNull(tasks.deletedAt)))
      .then(([row]) => row ?? { id: "" })
    await updateTask(db, id, { title: "À nous" })
    await updateTask(db, id, { reminderAt: "2026-06-01T08:00:00.000Z" })
    for (const [title, hour] of [
      ["Chez eux", "10"],
      ["Chez eux 2", "11"],
    ]) {
      const reminderDateTime = { dateTime: `2026-05-01T${hour}:00:00`, timeZone: "UTC" }
      changeAtMicrosoft(homeTasks(graph)[0], { title, reminderDateTime })
      await run(graph)
      const [row] = await db.select().from(tasks).where(eq(tasks.id, id))
      expect(row).toMatchObject({ title: "À nous", reminderAt: "2026-06-01T08:00:00.000Z" })
    }
  })

  test("range à part le rappel d'une tâche ajoutée à une liste partagée", async () => {
    const graph = sharedAccount()
    await run(graph)
    await share()
    homeTasks(graph).push(fakeTask("t9", { title: "Avec rappel", ...REMINDER }))
    await run(graph)
    const row = await titled("Avec rappel")
    const [overlay] = await db.select().from(taskOverlays).where(eq(taskOverlays.id, row.id))
    expect(overlay).toMatchObject({ reminderAt: "2026-05-01T08:00:00.000Z", syncVersion: null })
  })

  test("ramène dans la liste partagée une tâche supprimée avant le partage", async () => {
    const graph = sharedAccount()
    await run(graph)
    await deleteTask(db, (await titled("Lait")).id)
    const projectId = await share()
    changeAtMicrosoft(homeTasks(graph)[1], { title: "Lait entier" })
    await run(graph)
    expect(await titled("Lait entier")).toMatchObject({ projectId, deletedAt: null, spaceId: expect.any(String) })
    expect((await run(graph)).tasks).toMatchObject({ created: 0, updated: 0 })
  })
})

test("annonce les listes et leur nombre de tâches au fil de la lecture", async () => {
  const many = Array.from({ length: 25 }, (_, index) => fakeTask(`t${index}`, { title: `${index}` }))
  const seen: ListProgress[][] = []
  const graph = graphOf(account([], many), { maxPageSize: 10 })
  await run(graph, { onLists: (lists) => seen.push(lists) })
  expect(seen[0]?.map(({ name, tasks: count, done }) => [name, count, done])).toEqual([
    ["Tasks", 0, false],
    ["Home 🏠", 0, false],
  ])
  const counts = seen.map((lists) => lists[1]?.tasks)
  expect(counts).toEqual([...counts].sort((a, b) => (a ?? 0) - (b ?? 0)))
  expect(new Set(counts)).toEqual(new Set([0, 10, 20, 25]))
  expect(seen.at(-1)).toEqual([
    { id: INBOX_ID, name: "Tasks", tasks: 0, done: true, shared: false },
    { id: HOME_ID, name: "Home 🏠", tasks: 25, done: true, shared: true },
  ])
})

describe("famille", () => {
  test.each([true, false])(
    "chaque tâche a sa date de création, la même pour tous (mêmes identifiants : %p)",
    (sameIds) => {
      const born = createFamily({ sameIds }).map(({ lists }) =>
        lists.map(
          ({ list, tasks: found }) => [list.isShared, found.map((task) => task.createdDateTime).join()] as const,
        ),
      )
      const shared = born.map((lists) => lists.filter(([isShared]) => isShared).map(([, dates]) => dates))
      expect(shared[1]).toEqual(shared[0] ?? [])
      const dates = [...born.flatMap((lists) => lists.filter(([isShared]) => !isShared)), ...(born[0] ?? [])]
      const each = new Set(dates.flatMap(([, joined]) => joined.split(",")))
      expect(each.size).toBe(
        createFamily().flatMap(({ lists }, index) =>
          lists.filter(({ list }) => index === 0 || !list.isShared).flatMap(({ tasks: found }) => found),
        ).length,
      )
    },
  )

  test.each([true, false])(
    "chaque membre reçoit ses listes et les listes communes (mêmes identifiants : %p)",
    async (sameIds) => {
      const graph = createFakeGraph(createFamily({ sameIds }))
      const report = await run(graph, {}, "ben")
      expect(report).toMatchObject({ complete: true, lists: { read: 3, created: 2 }, tasks: { created: 8 } })
      const shared = await db.select().from(projects)
      expect(shared.map(({ source }) => [source?.shared, source?.owned])).toEqual([
        [true, false],
        [true, false],
      ])
    },
  )
})

test("importe 10 000 tâches en quelques secondes", async () => {
  const many = Array.from({ length: 10_000 }, (_, index) =>
    fakeTask(`t${index}`, {
      title: `Tâche ${index}`,
      body: { content: "<p>Une note</p>", contentType: "html" },
      dueDateTime: { dateTime: "2026-06-01T22:00:00.0000000", timeZone: "UTC" },
      checklistItems: index % 2 === 0 ? [{ id: "s", displayName: "étape", isChecked: false }] : [],
    }),
  )
  const graph = graphOf(account([], many))
  const start = performance.now()
  await run(graph)
  const first = performance.now() - start
  const report = await run(graph)
  console.log(`premier import ${Math.round(first)} ms, second ${Math.round(performance.now() - start - first)} ms`)
  expect(report.tasks).toMatchObject({ unchanged: 10_000, updated: 0 })
  expect(first).toBeLessThan(15_000)
}, 60_000)
