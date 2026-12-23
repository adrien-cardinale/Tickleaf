import { beforeEach, describe, expect, test } from "bun:test"
import { attachments, type Db, projects, sections, spaces, taskOverlays, tasks } from "@tickleaf/db"
import { eq, isNull } from "@tickleaf/db/orm"
import { generateMasterKey } from "../crypto/master-key"
import { sourceKey } from "../import/source-ids"
import { shareProject, stopSharingProject } from "../sharing/share-project"
import { createSpace } from "../sharing/spaces"
import { createMemoryDb } from "../test-support/memory-db"
import {
  archiveProject,
  createProject,
  listProjects,
  moveProject,
  removeProject,
  restoreProjects,
  undoProjectMove,
} from "./projects"
import { addQuickTask } from "./quick-add"
import { createSection, listSections, removeSection, restoreSection } from "./sections"
import {
  completeTask,
  createSubtask,
  createTask,
  deleteTask,
  idAfterChange,
  listAllTasks,
  reopenTask,
  reorderTasks,
  restoreTasks,
  setFocus,
  updateTask,
  updateTasks,
} from "./tasks"

const PLACE = { latitude: 48.85, longitude: 2.35, radius: 200, label: "Bureau" }
const REMINDER = "2026-12-24T08:00:00.000Z"

let db: Db
let spaceId: string

beforeEach(async () => {
  db = await createMemoryDb()
  spaceId = await newSpace("Famille")
})

async function newSpace(name: string): Promise<string> {
  const masterKey = generateMasterKey()
  return (await createSpace(db, { name, memberName: "Ana", serverUrl: "https://tickleaf.test", masterKey })).id
}

async function sharedProject(name = "Courses") {
  return shareProject(db, (await createProject(db, name)).id, spaceId)
}

function newTask(projectId: string | null, title = "Pain") {
  return createTask(db, { title, due: null, projectId })
}

async function rowOf(id: string) {
  const [row] = await db.select().from(tasks).where(eq(tasks.id, id))
  if (!row) throw new Error("missing row")
  return row
}

async function overlayOf(id: string) {
  const [row] = await db.select().from(taskOverlays).where(eq(taskOverlays.id, id))
  return row ?? null
}

async function onlyTask() {
  const [task, ...others] = await listAllTasks(db)
  expect(others).toEqual([])
  if (!task) throw new Error("missing task")
  return task
}

async function attach(taskId: string, space: string | null = null) {
  const now = new Date().toISOString()
  const file = { name: "ticket.pdf", contentType: "application/pdf", size: 3, sha256: "a".repeat(64) }
  await db
    .insert(attachments)
    .values({ ...file, id: crypto.randomUUID(), taskId, spaceId: space, createdAt: now, updatedAt: now })
}

function liveAttachments() {
  return db.select().from(attachments).where(isNull(attachments.deletedAt))
}

describe("partage d’une liste", () => {
  test("recrée tout sous de nouveaux identifiants et marque les anciennes lignes supprimées", async () => {
    const project = await createProject(db, "Courses")
    const section = await createSection(db, project.id, "Frais")
    const task = await createTask(db, { title: "Lait", due: null, projectId: project.id, sectionId: section.id })
    const step = await createSubtask(db, task.id, "Demi-écrémé")
    await attach(task.id)
    const shared = await shareProject(db, project.id, spaceId)

    expect(shared).toMatchObject({ name: "Courses", spaceId, parentId: null, createdAt: project.createdAt })
    expect(shared.id).not.toBe(project.id)
    const [newSection] = await listSections(db)
    expect(newSection).toMatchObject({ name: "Frais", projectId: shared.id, spaceId })
    const [parent, child] = (await listAllTasks(db)).sort((a) => (a.parentId === null ? -1 : 1))
    expect(parent).toMatchObject({ title: "Lait", projectId: shared.id, sectionId: newSection?.id, spaceId })
    expect(child).toMatchObject({ title: "Demi-écrémé", parentId: parent?.id, projectId: null, spaceId })
    expect(await liveAttachments()).toMatchObject([{ taskId: parent?.id, spaceId, sha256: "a".repeat(64) }])
    for (const id of [task.id, step.id]) {
      expect(await rowOf(id)).toMatchObject({ spaceId: null, deletedAt: expect.any(String), syncVersion: null })
    }
    const oldSections = await db.select().from(sections).where(eq(sections.id, section.id))
    expect(oldSections[0]?.deletedAt).not.toBeNull()
  })

  test("garde pour moi le rappel, le focus et le lieu", async () => {
    const project = await createProject(db, "Courses")
    const task = await createTask(db, { title: "Lait", due: "2026-12-24", projectId: project.id, place: PLACE })
    await updateTask(db, task.id, { reminderAt: REMINDER, focusDate: "2026-12-24" })
    const shared = await shareProject(db, project.id, spaceId)

    const personal = { reminderAt: REMINDER, focusDate: "2026-12-24", place: PLACE }
    const copy = await onlyTask()
    expect(copy).toMatchObject(personal)
    expect(await overlayOf(copy.id)).toMatchObject({ ...personal, deletedAt: null, syncVersion: null })

    await stopSharingProject(db, shared.id)
    const back = await onlyTask()
    expect(back).toMatchObject({ ...personal, spaceId: null })
    expect(await overlayOf(back.id)).toBeNull()
    expect((await overlayOf(copy.id))?.deletedAt).not.toBeNull()
  })

  test("garde l’origine importée et les horloges des champs", async () => {
    const project = await createProject(db, "Courses")
    const task = await newTask(project.id)
    const source = { provider: "microsoft-todo", id: "AAMk", importedAt: "2026-12-01T00:00:00.000Z" } as const
    const clocks = { title: "2026-12-02T00:00:00.000Z", reminderAt: "2026-12-03T00:00:00.000Z" }
    // As received from another device: a local edit never moves a clock back.
    const received = { source, clocks, reminderAt: REMINDER, syncVersion: 1 }
    await db.update(tasks).set(received).where(eq(tasks.id, task.id))
    await shareProject(db, project.id, spaceId)
    const copy = await rowOf((await onlyTask()).id)
    expect(copy.source).toEqual(source)
    expect(copy.createdAt).toBe(task.createdAt)
    expect(copy.clocks.title).toBe(clocks.title)
    expect(copy.clocks).not.toHaveProperty("reminderAt")
    expect((await overlayOf(copy.id))?.clocks.reminderAt).toBe(clocks.reminderAt)
  })

  test("emmène ce que j’ai supprimé d’une liste qui était partagée dans To Do, étapes comprises", async () => {
    const importedAt = "2026-12-01T00:00:00.000Z"
    const source = (id: string, extra?: Record<string, string>) => ({
      provider: "microsoft-todo" as const,
      id,
      importedAt,
      extra,
    })
    const project = await createProject(db, "Courses")
    const [kept, gone] = [await newTask(project.id, "Gâteau"), await newTask(project.id, "Lait")]
    const [step, goneStep] = [await createSubtask(db, kept.id, "Farine"), await createSubtask(db, gone.id, "Entier")]
    await db
      .update(projects)
      .set({ source: { ...source("liste"), shared: true } })
      .where(eq(projects.id, project.id))
    for (const { id, parentId } of [kept, gone, step, goneStep]) {
      const extra: Record<string, string> = parentId ? { task: sourceKey(parentId) } : { list: sourceKey("liste") }
      await db
        .update(tasks)
        .set({ source: source(id, extra) })
        .where(eq(tasks.id, id))
    }
    await deleteTask(db, step.id)
    await deleteTask(db, gone.id)
    const { id: projectId } = await shareProject(db, project.id, spaceId)

    const inSpace = await db.select().from(tasks).where(eq(tasks.spaceId, spaceId))
    const copyOf = (id: string) => inSpace.find((row) => row.source?.id === id)
    const deletedAt = expect.any(String)
    expect(copyOf(kept.id)).toMatchObject({ projectId, deletedAt: null })
    expect(copyOf(step.id)).toMatchObject({ parentId: copyOf(kept.id)?.id, deletedAt })
    expect(copyOf(gone.id)).toMatchObject({ projectId, deletedAt })
    expect(copyOf(goneStep.id)).toMatchObject({ parentId: copyOf(gone.id)?.id, deletedAt })
  })

  test("emmène les sous-projets actifs et laisse les archivés à leur propriétaire", async () => {
    const home = await createProject(db, "Maison")
    const garden = await createProject(db, "Jardin", home.id)
    const seeds = await createProject(db, "Graines", garden.id)
    const old = await createProject(db, "Vieux", garden.id)
    await archiveProject(db, old.id)
    await newTask(seeds.id, "Semer")
    const shared = await shareProject(db, garden.id, spaceId)
    const active = await listProjects(db)
    expect(active.find((project) => project.name === "Graines")).toMatchObject({ parentId: shared.id, spaceId })
    expect(active.find((project) => project.name === "Maison")).toMatchObject({ id: home.id, spaceId: null })
    expect(shared.parentId).toBeNull()
    const [archived] = await db.select().from(projects).where(eq(projects.id, old.id))
    expect(archived).toMatchObject({ spaceId: null, deletedAt: null })
  })

  test("refuse un espace inconnu ou une liste déjà partagée ailleurs, et ne fait rien la seconde fois", async () => {
    const project = await createProject(db, "Courses")
    await expect(shareProject(db, project.id, "f".repeat(32))).rejects.toThrow()
    const shared = await shareProject(db, project.id, spaceId)
    expect((await shareProject(db, shared.id, spaceId)).id).toBe(shared.id)
    await expect(shareProject(db, shared.id, await newSpace("Bureau"))).rejects.toThrow()
  })

  test("partage une liste de 1 200 tâches en une fois", async () => {
    const project = await createProject(db, "Longue")
    const { id: _, ...first } = await newTask(project.id, "0")
    const rows = Array.from({ length: 1_199 }, (__, index) => ({
      ...first,
      id: crypto.randomUUID(),
      title: `${index}`,
    }))
    for (let index = 0; index < rows.length; index += 400) {
      await db.insert(tasks).values(rows.slice(index, index + 400))
    }
    await shareProject(db, project.id, spaceId)
    const copies = await listAllTasks(db)
    expect(copies).toHaveLength(1_200)
    expect(copies.every((task) => task.spaceId === spaceId)).toBe(true)
  })
})

describe("création dans une liste partagée", () => {
  test("chaque ligne créée suit l’espace de son projet ou de son parent", async () => {
    const shared = await sharedProject()
    const task = await newTask(shared.id)
    expect(task.spaceId).toBe(spaceId)
    expect((await createSubtask(db, task.id, "Complet")).spaceId).toBe(spaceId)
    expect((await createSection(db, shared.id, "Frais")).spaceId).toBe(spaceId)
    expect((await createProject(db, "Marché", shared.id)).spaceId).toBe(spaceId)
    expect((await newTask(null)).spaceId).toBeNull()
  })

  test("l’ajout rapide suit le projet nommé, et le focus reste personnel", async () => {
    const shared = await sharedProject()
    const parsed = { title: "Pain", projectName: "courses", due: null, dueTime: null, focusDate: "2026-12-24" }
    const defaults = { due: null, projectId: null, sectionId: null }
    const { task } = await addQuickTask(db, { ...parsed, priority: 4, recurrence: null } as never, defaults)
    expect(task).toMatchObject({ projectId: shared.id, spaceId })
    expect(await overlayOf(task.id)).toMatchObject({ focusDate: "2026-12-24" })
  })
})

describe("champs personnels d’une tâche partagée", () => {
  test("un changement personnel n’envoie rien aux autres membres", async () => {
    const task = await newTask((await sharedProject()).id)
    await db.update(tasks).set({ syncVersion: 7 }).where(eq(tasks.id, task.id))
    const previous = await setFocus(db, [task.id], "2026-12-24")
    expect(await rowOf(task.id)).toMatchObject({ focusDate: "2026-12-24", syncVersion: 7, updatedAt: task.updatedAt })
    expect(await overlayOf(task.id)).toMatchObject({ focusDate: "2026-12-24", syncVersion: null })
    await restoreTasks(db, previous)
    expect(await rowOf(task.id)).toMatchObject({ focusDate: null, syncVersion: 7 })
    expect((await overlayOf(task.id))?.focusDate).toBeNull()
  })

  test("un changement mêlé écrit les deux", async () => {
    const task = await newTask((await sharedProject()).id)
    await updateTask(db, task.id, { title: "Pain complet", place: PLACE })
    expect(await rowOf(task.id)).toMatchObject({ title: "Pain complet", place: PLACE, syncVersion: null })
    expect(await overlayOf(task.id)).toMatchObject({ place: PLACE })
  })
})

describe("passage d’une tâche d’un journal à l’autre", () => {
  test("déplacer une tâche vers une liste partagée la recrée avec ses étapes et ses fichiers", async () => {
    const shared = await sharedProject()
    const task = await newTask(null)
    await createSubtask(db, task.id, "Complet")
    await attach(task.id)
    const previous = await updateTask(db, task.id, { projectId: shared.id })
    const id = idAfterChange(previous)
    expect(id).not.toBe(task.id)
    expect(await rowOf(id)).toMatchObject({ projectId: shared.id, spaceId, title: "Pain", parentId: null })
    const all = await listAllTasks(db)
    expect(all.map((row) => row.spaceId)).toEqual([spaceId, spaceId])
    expect(all.find((row) => row.title === "Complet")?.parentId).toBe(id)
    expect(await liveAttachments()).toMatchObject([{ taskId: id, spaceId }])
  })

  test("l’annulation ramène l’original et supprime la copie", async () => {
    const shared = await sharedProject()
    const task = await newTask(null)
    const step = await createSubtask(db, task.id, "Complet")
    await attach(task.id)
    await updateTask(db, task.id, { reminderAt: REMINDER })
    await restoreTasks(db, await updateTasks(db, [task.id], { projectId: shared.id }))
    const all = await listAllTasks(db)
    expect(all.map((row) => row.id).sort()).toEqual([task.id, step.id].sort())
    expect(await rowOf(task.id)).toMatchObject({ projectId: null, spaceId: null, reminderAt: REMINDER })
    expect(await liveAttachments()).toMatchObject([{ taskId: task.id, spaceId: null }])
  })

  test("une étape sélectionnée avec sa tâche la suit au lieu de faire échouer le déplacement", async () => {
    const shared = await sharedProject()
    const task = await newTask(null)
    const step = await createSubtask(db, task.id, "Complet")
    const previous = await updateTasks(db, [step.id, task.id], { projectId: shared.id })
    const moved = await listAllTasks(db)
    expect(moved).toHaveLength(2)
    expect(moved.find((row) => row.title === "Complet")?.parentId).toBe(
      moved.find((row) => row.title === "Pain")?.id ?? "",
    )
    await restoreTasks(db, previous)
    expect((await listAllTasks(db)).map((row) => row.id).sort()).toEqual([task.id, step.id].sort())
  })

  test("une tâche qui sort perd son responsable et garde le reste du changement demandé", async () => {
    const shared = await sharedProject()
    const task = await createTask(db, { title: "Pain", due: null, projectId: shared.id, assigneeId: "membre" })
    const id = idAfterChange(await updateTask(db, task.id, { projectId: null, title: "Pain d’épices" }))
    expect(await rowOf(id)).toMatchObject({ title: "Pain d’épices", assigneeId: null, spaceId: null, projectId: null })
  })

  test("changer de liste dans le même espace garde l’identifiant", async () => {
    const [first, second] = [await sharedProject("A"), await sharedProject("B")]
    const task = await newTask(first.id)
    expect(idAfterChange(await updateTask(db, task.id, { projectId: second.id }))).toBe(task.id)
    expect(await rowOf(task.id)).toMatchObject({ projectId: second.id, spaceId })
  })

  test("passer d’un espace à un autre recrée aussi la tâche", async () => {
    const task = await newTask((await sharedProject()).id)
    const other = await newSpace("Bureau")
    const work = await shareProject(db, (await createProject(db, "Travail")).id, other)
    const id = idAfterChange(await updateTask(db, task.id, { projectId: work.id }))
    expect(await rowOf(id)).toMatchObject({ spaceId: other, projectId: work.id })
    expect((await rowOf(task.id)).deletedAt).not.toBeNull()
  })

  test("réordonner et changer de section ne sort pas la tâche de son espace", async () => {
    const shared = await sharedProject()
    const section = await createSection(db, shared.id, "Frais")
    const [first, second] = [await newTask(shared.id, "A"), await newTask(shared.id, "B")]
    await updateTask(db, second.id, { sectionId: section.id })
    await reorderTasks(db, [second.id, first.id])
    expect((await listAllTasks(db)).every((task) => task.spaceId === spaceId)).toBe(true)
    const removed = await removeSection(db, section.id)
    if (!removed) throw new Error("missing section")
    await restoreSection(db, removed.section)
    await restoreTasks(db, removed.movedTasks)
    expect(await rowOf(second.id)).toMatchObject({ sectionId: section.id, spaceId })
    expect(await listSections(db)).toHaveLength(1)
  })
})

describe("projets et espaces", () => {
  test("ranger un projet sous une liste partagée le partage, et l’annulation le rend", async () => {
    const shared = await sharedProject()
    const market = await createProject(db, "Marché")
    await newTask(market.id)
    const move = await moveProject(db, market.id, shared.id)
    if (!move) throw new Error("move failed")
    const moved = (await listProjects(db)).find((project) => project.id === move.id)
    expect(moved).toMatchObject({ name: "Marché", parentId: shared.id, spaceId })
    expect((await onlyTask()).spaceId).toBe(spaceId)
    await undoProjectMove(db, move)
    expect((await listProjects(db)).find((project) => project.name === "Marché")).toMatchObject({
      id: market.id,
      parentId: null,
      spaceId: null,
    })
    expect(await onlyTask()).toMatchObject({ projectId: market.id, spaceId: null })
  })

  test("refuse de ranger une liste partagée sous un projet personnel", async () => {
    const shared = await sharedProject()
    const home = await createProject(db, "Maison")
    await expect(moveProject(db, shared.id, home.id)).rejects.toThrow()
  })

  for (const [name, act] of [
    ["archiver", archiveProject],
    ["supprimer", removeProject],
  ] as const) {
    test(`${name} une liste partagée rend ses tâches à ma boîte de réception, et l’annulation la rétablit`, async () => {
      const shared = await sharedProject()
      const task = await newTask(shared.id)
      await createSubtask(db, task.id, "Complet")
      const cascade = await act(db, shared.id)
      if (!cascade) throw new Error("cascade failed")
      const inbox = await listAllTasks(db)
      expect(inbox).toHaveLength(2)
      expect(inbox.every((row) => row.spaceId === null && row.projectId === null)).toBe(true)
      expect((await rowOf(task.id)).deletedAt).not.toBeNull()
      await restoreProjects(db, cascade.projects)
      await restoreTasks(db, cascade.movedTasks)
      expect(await listProjects(db)).toMatchObject([{ id: shared.id, spaceId }])
      expect((await listAllTasks(db)).map((row) => row.spaceId)).toEqual([spaceId, spaceId])
      expect(await rowOf(task.id)).toMatchObject({ projectId: shared.id, deletedAt: null })
    })
  }
})

describe("annulation à plusieurs", () => {
  test("annuler ma coche garde ce qu’un autre membre a écrit entre-temps", async () => {
    const task = await newTask((await sharedProject()).id)
    const previous = await completeTask(db, task.id)
    await updateTask(db, task.id, { description: "Écrit par Bo" })
    await restoreTasks(db, previous)
    expect(await rowOf(task.id)).toMatchObject({ completedAt: null, description: "Écrit par Bo" })
  })

  test("annuler une suppression ne remplace pas les autres champs", async () => {
    const task = await newTask((await sharedProject()).id)
    const previous = await deleteTask(db, task.id)
    await db.update(tasks).set({ title: "Pain complet" }).where(eq(tasks.id, task.id))
    await restoreTasks(db, previous)
    expect(await rowOf(task.id)).toMatchObject({ deletedAt: null, title: "Pain complet" })
  })
})

describe("qui a ajouté et terminé une tâche partagée", () => {
  async function ownId(): Promise<string> {
    const [space] = await db.select().from(spaces).where(eq(spaces.id, spaceId))
    return space?.memberId ?? ""
  }

  test("retient le membre, et l’oublie à la réouverture", async () => {
    const { id } = await newTask((await sharedProject()).id)
    expect(await rowOf(id)).toMatchObject({ createdBy: await ownId(), completedBy: null })
    const undo = await completeTask(db, id)
    expect((await rowOf(id)).completedBy).toBe(await ownId())
    await restoreTasks(db, undo)
    expect(await rowOf(id)).toMatchObject({ completedAt: null, completedBy: null })
    await completeTask(db, id)
    await reopenTask(db, id)
    expect((await rowOf(id)).completedBy).toBeNull()
  })

  test("ne nomme personne sur une tâche personnelle, ni après la fin du partage", async () => {
    const mine = await newTask(null)
    await completeTask(db, mine.id)
    expect(await rowOf(mine.id)).toMatchObject({ createdBy: null, completedBy: null })
    const list = await sharedProject()
    await newTask(list.id, "Lait")
    await stopSharingProject(db, list.id)
    const milk = (await listAllTasks(db)).find(({ title }) => title === "Lait")
    expect(milk).toMatchObject({ createdBy: null, spaceId: null })
  })
})
