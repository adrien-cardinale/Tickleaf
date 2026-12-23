import { describe, expect, test } from "bun:test"
import { compareTasks } from "./sort"
import type { Task } from "./types"
import { buildTodayView, buildUpcomingView, countTasks, matchesSearch } from "./views"

const TODAY = "2026-10-16"
const NOW = new Date(2026, 9, 16, 12, 0)

function task(overrides: Partial<Task>): Task {
  return {
    id: crypto.randomUUID(),
    title: "Tâche",
    description: "",
    due: null,
    dueTime: null,
    dueTimeZone: null,
    reminderAt: null,
    recurrence: null,
    place: null,
    priority: 4,
    projectId: null,
    sectionId: null,
    parentId: null,
    position: 0,
    completedAt: null,
    focusDate: null,
    labels: [],
    links: [],
    assigneeId: null,
    spaceId: null,
    source: null,
    createdAt: "2026-10-01T00:00:00.000Z",
    updatedAt: "2026-10-01T00:00:00.000Z",
    ...overrides,
  }
}

describe("views", () => {
  test("sorts by priority, then due, then creation", () => {
    const tasks = [
      task({ id: "c", priority: 2, due: null }),
      task({ id: "b", priority: 2, due: "2026-10-20" }),
      task({ id: "a", priority: 1, due: "2026-12-01" }),
    ]
    expect(tasks.sort(compareTasks).map((item) => item.id)).toEqual(["a", "b", "c"])
  })

  test("splits overdue and today", () => {
    const view = buildTodayView([task({ due: "2026-10-15" }), task({ due: TODAY }), task({ due: null })], NOW)
    expect(view.overdue).toHaveLength(1)
    expect(view.today).toHaveLength(1)
  })

  test("moves a task of today to overdue once its time has passed", () => {
    const tasks = [
      task({ id: "past", due: TODAY, dueTime: "09:00" }),
      task({ id: "later", due: TODAY, dueTime: "18:00" }),
      task({ id: "allDay", due: TODAY }),
    ]
    const view = buildTodayView(tasks, NOW)
    expect(view.overdue.map((item) => item.id)).toEqual(["past"])
    expect(view.today.map((item) => item.id).sort()).toEqual(["allDay", "later"])
  })

  test("always shows the first two upcoming days", () => {
    const view = buildUpcomingView([task({ due: "2026-10-20" }), task({ due: "2026-11-30" })], TODAY)
    expect(view.days.map((day) => day.date)).toEqual(["2026-10-17", "2026-10-18", "2026-10-20"])
    expect(view.later).toHaveLength(1)
  })

  test("counts tasks per view", () => {
    const counts = countTasks(
      [task({ due: "2026-10-10" }), task({ due: "2026-10-20", projectId: "p" }), task({ completedAt: TODAY })],
      TODAY,
    )
    expect(counts).toEqual({ inbox: 1, today: 1, focus: 0, upcoming: 1, matrix: 0, completed: 1, byProject: { p: 1 } })
  })

  test("counts the open tasks in focus today", () => {
    const counts = countTasks(
      [task({ focusDate: TODAY }), task({ focusDate: "2026-10-15" }), task({ focusDate: TODAY, completedAt: TODAY })],
      TODAY,
    )
    expect(counts.focus).toBe(1)
  })

  test("leaves subtasks out of the counts", () => {
    const counts = countTasks([task({ due: TODAY }), task({ parentId: "parent" })], TODAY)
    expect(counts).toEqual({ inbox: 1, today: 1, focus: 0, upcoming: 0, matrix: 0, completed: 0, byProject: {} })
  })
})

describe("recherche", () => {
  const item = task({ title: "Peindre la porte", description: "Deux couches", labels: ["Maison", "Travaux d’été"] })

  test("cherche dans le titre, la description et les étiquettes", () => {
    expect(matchesSearch(item, "  PORTE ")).toBe(true)
    expect(matchesSearch(item, "couches")).toBe(true)
    expect(matchesSearch(item, "maison")).toBe(true)
    expect(matchesSearch(item, "jardin")).toBe(false)
    expect(matchesSearch(item, "")).toBe(true)
  })

  test("filtre par étiquette avec @", () => {
    expect(matchesSearch(item, "@mais")).toBe(true)
    expect(matchesSearch(item, "@porte")).toBe(false)
    expect(matchesSearch(item, "@maison porte")).toBe(true)
    expect(matchesSearch(item, "@maison jardin")).toBe(false)
    expect(matchesSearch(item, '@"travaux d’été"')).toBe(true)
    expect(matchesSearch(item, "@")).toBe(true)
    expect(matchesSearch(task({}), "@")).toBe(false)
  })
})
