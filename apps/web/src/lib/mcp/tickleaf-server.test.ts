import { beforeEach, describe, expect, test } from "bun:test"
import type { Db } from "@tickleaf/db"
import { createProject } from "../services/projects"
import { createSection } from "../services/sections"
import { createTask } from "../services/tasks"
import { createMemoryDb } from "../test-support/memory-db"
import type { McpDataAccess } from "./data-access"
import { handleMcpMessage, type McpServer } from "./protocol"
import { createTickleafServer } from "./tickleaf-server"

const NOW = new Date(2026, 11, 12, 10, 0)

let db: Db
let server: McpServer
let writes: number

beforeEach(async () => {
  db = await createMemoryDb()
  writes = 0
  const access: McpDataAccess = {
    read: (task) => task(db),
    write: (task) => {
      writes += 1
      return task(db)
    },
    now: () => NOW,
  }
  server = createTickleafServer(access, "0.0.0")
})

async function call(name: string, args: Record<string, unknown> = {}) {
  const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } })
  const reply = await handleMcpMessage(body, server)
  const result = JSON.parse(reply.body ?? "null").result
  const text: string = result.content[0].text
  return { isError: result.isError as boolean, text, data: result.isError ? null : JSON.parse(text) }
}

describe("outils Tickleaf", () => {
  test("liste les outils dans un ordre stable", () => {
    expect(server.tools.map((tool) => tool.name)).toEqual([
      "list_projects",
      "list_tasks",
      "get_task",
      "create_task",
      "update_task",
      "complete_task",
      "reopen_task",
      "delete_task",
    ])
  })

  test("crée une tâche dans la boîte de réception puis la retrouve", async () => {
    const created = await call("create_task", {
      title: "Appeler Léa",
      due: "2026-12-12",
      due_time: "14:30",
      priority: 1,
    })
    expect(created.isError).toBe(false)
    expect(created.data).toMatchObject({ title: "Appeler Léa", due: "2026-12-12", due_time: "14:30", priority: 1 })
    expect(writes).toBe(1)
    const today = await call("list_tasks", { view: "today" })
    expect(today.data.total).toBe(1)
    expect(today.data.tasks[0].id).toBe(created.data.id)
    const inbox = await call("list_tasks", { view: "inbox" })
    expect(inbox.data.tasks[0].project_id).toBeNull()
  })

  test("montre dans la boîte de réception une tâche dont le projet est supprimé", async () => {
    await createTask(db, { title: "Appel", due: null, projectId: "supprimé" })
    const inbox = await call("list_tasks", { view: "inbox" })
    expect(inbox.data.tasks).toMatchObject([{ title: "Appel", project_id: null }])
  })

  test("range la tâche dans le projet de sa section", async () => {
    const project = await createProject(db, "Maison")
    const section = await createSection(db, project.id, "Cuisine")
    const created = await call("create_task", { title: "Ampoule", section_id: section.id })
    expect(created.data).toMatchObject({ project_id: project.id, section_id: section.id })
    const projects = await call("list_projects")
    expect(projects.data.projects[0].sections).toEqual([{ id: section.id, name: "Cuisine" }])
  })

  test("refuse une heure sans date", async () => {
    const created = await call("create_task", { title: "Appel", due_time: "09:00" })
    expect(created.isError).toBe(true)
    expect(created.text).toContain("due_time")
  })

  test("refuse une date mal formée avec un message clair", async () => {
    const created = await call("create_task", { title: "Appel", due: "12/12/2026" })
    expect(created.isError).toBe(true)
    expect(created.text).toContain("due")
  })

  test("modifie, termine, rouvre puis supprime une tâche", async () => {
    const { data: task } = await call("create_task", { title: "Rapport" })
    const updated = await call("update_task", { id: task.id, due: "2026-12-20", priority: 2 })
    expect(updated.data).toMatchObject({ due: "2026-12-20", priority: 2 })
    expect((await call("complete_task", { id: task.id })).data.completed_at).not.toBeNull()
    expect((await call("list_tasks")).data.total).toBe(0)
    expect((await call("list_tasks", { include_completed: true })).data.total).toBe(1)
    expect((await call("reopen_task", { id: task.id })).data.completed_at).toBeNull()
    expect((await call("delete_task", { id: task.id })).data.deleted_ids).toEqual([task.id])
    expect((await call("get_task", { id: task.id })).isError).toBe(true)
  })

  test("garde le jour d’origine d’une répétition sans l’exposer", async () => {
    const recurrence = { unit: "month", interval: 1 }
    const { data: task } = await call("create_task", { title: "Loyer", due: "2027-01-31", recurrence })
    const completed = await call("complete_task", { id: task.id })
    expect(completed.data.due).toBe("2027-02-28")
    expect(completed.data.recurrence).toEqual(recurrence)
    await call("update_task", { id: task.id, title: "Loyer mars", recurrence })
    expect((await call("complete_task", { id: task.id })).data.due).toBe("2027-03-31")
  })

  test("lit et écrit une répétition complète", async () => {
    const recurrence = { unit: "week", interval: 2, weekdays: ["monday", "thursday"], remaining: 2 }
    const { data: task } = await call("create_task", { title: "Piscine", due: "2026-12-14", recurrence })
    expect(task.recurrence).toEqual(recurrence)
    const completed = await call("complete_task", { id: task.id })
    expect(completed.data).toMatchObject({ due: "2026-12-17", completed_at: null, recurrence: { remaining: 1 } })
    expect((await call("complete_task", { id: task.id })).data.completed_at).not.toBeNull()
    const nth = { unit: "month", interval: 1, nth: { index: -1, weekdays: ["friday"] }, until: "2027-06-30" }
    expect((await call("update_task", { id: task.id, recurrence: nth })).data.recurrence).toEqual(nth)
    const refused = await call("update_task", { id: task.id, recurrence: { ...nth, unit: "week" } })
    expect(refused.isError).toBe(true)
  })

  test("étiquette, filtre et relie une tâche", async () => {
    const { data: task } = await call("create_task", {
      title: "Devis",
      labels: ["Maison", "maison", " Travaux  été "],
      links: [{ url: "https://site.ch/devis", title: "Devis" }],
    })
    expect(task).toMatchObject({
      labels: ["Maison", "Travaux été"],
      links: [{ url: "https://site.ch/devis", title: "Devis" }],
    })
    await call("create_task", { title: "Autre" })
    expect((await call("list_tasks", { label: "MAISON" })).data.total).toBe(1)
    expect((await call("update_task", { id: task.id, labels: [] })).data.labels).toEqual([])
    const refused = await call("update_task", { id: task.id, links: [{ url: "javascript:alert(1)" }] })
    expect(refused.isError).toBe(true)
  })

  test("renvoie les sous-tâches avec la tâche", async () => {
    const { data: parent } = await call("create_task", { title: "Voyage" })
    const { data: child } = await call("create_task", { title: "Billets", parent_id: parent.id })
    const fetched = await call("get_task", { id: parent.id })
    expect(fetched.data.subtasks.map((subtask: { id: string }) => subtask.id)).toEqual([child.id])
    const listed = await call("list_tasks")
    expect(listed.data.total).toBe(1)
    expect(listed.data.tasks[0].subtask_count).toBe(1)
  })
})
