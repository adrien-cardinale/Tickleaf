import { beforeEach, describe, expect, test } from "bun:test"
import type { Db } from "@tickleaf/db"
import { displayedTasks, withOrphansInInbox } from "./displayed-tasks"
import { createProject, listProjects } from "./services/projects"
import { createTask, listAllTasks } from "./services/tasks"
import { createMemoryDb } from "./test-support/memory-db"

let db: Db

beforeEach(async () => {
  db = await createMemoryDb()
})

async function displayed() {
  return withOrphansInInbox(await listAllTasks(db), await listProjects(db))
}

describe("tâches orphelines", () => {
  test("montre dans la boîte de réception une tâche dont le projet est inconnu", async () => {
    await createTask(db, { title: "Appel", due: null, projectId: "supprimé", sectionId: "section" })
    expect((await displayed())[0]).toMatchObject({ projectId: null, sectionId: null })
    expect((await listAllTasks(db))[0]).toMatchObject({ projectId: "supprimé", sectionId: "section" })
  })

  test("laisse dans son projet une tâche dont le projet est actif", async () => {
    const project = await createProject(db, "Maison")
    await createTask(db, { title: "Appel", due: null, projectId: project.id })
    expect((await displayed())[0]?.projectId).toBe(project.id)
  })

  test("montre comme une tâche une sous-tâche dont le parent est inconnu", async () => {
    await createTask(db, { title: "Étape", due: null, projectId: null, parentId: "supprimé" })
    expect((await displayed())[0]?.parentId).toBeNull()
  })

  test("ne montre pas dans un projet ou sous une tâche ce qui vient d’un autre espace", async () => {
    const project = await createProject(db, "Maison")
    const parent = await createTask(db, { title: "Appel", due: null, projectId: project.id })
    const stranger = { ...parent, spaceId: "f".repeat(32) }
    const intruders = [
      { ...stranger, id: "a" },
      { ...stranger, id: "b", projectId: null, parentId: parent.id },
    ]
    const [, first, second] = withOrphansInInbox([parent, ...intruders], [project])
    expect(first?.projectId).toBeNull()
    expect(second?.parentId).toBeNull()
  })

  test("ne change rien tant que les projets ne sont pas chargés", async () => {
    await createTask(db, { title: "Appel", due: null, projectId: "supprimé" })
    const tasks = await listAllTasks(db)
    expect(displayedTasks(tasks, undefined)).toBe(tasks)
    expect(displayedTasks(undefined, [])).toBeUndefined()
  })

  test("garde le même résultat pour les mêmes données", async () => {
    const tasks = await listAllTasks(db)
    const projects = await listProjects(db)
    expect(displayedTasks(tasks, projects)).toBe(displayedTasks(tasks, projects))
  })
})
