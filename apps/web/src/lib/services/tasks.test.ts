import { beforeEach, describe, expect, test } from "bun:test"
import { parseQuickAdd, sortManually, type Task } from "@tickleaf/core"
import { type Db, tasks } from "@tickleaf/db"
import { eq } from "@tickleaf/db/orm"
import { createMemoryDb } from "../test-support/memory-db"
import { deviceTimeZone } from "./clock"
import { addQuickTask } from "./quick-add"
import { setLabel } from "./task-labels"
import {
  completeTask,
  completeTasks,
  createSubtask,
  createTask,
  deleteTasks,
  getTask,
  listAllTasks,
  reopenTasks,
  reorderAmong,
  reorderTasks,
  rescheduleOverdue,
  restoreTasks,
  setFocus,
  setRecurrence,
  updateTask,
  updateTasks,
} from "./tasks"

let db: Db

beforeEach(async () => {
  db = await createMemoryDb()
})

async function reload(id: string) {
  return getTask(db, id)
}

describe("heure d’échéance", () => {
  test("enregistre une heure avec la date", async () => {
    const task = await createTask(db, { title: "Appel", due: "2026-11-07", dueTime: "14:30", projectId: null })
    expect((await reload(task.id))?.dueTime).toBe("14:30")
  })

  test("refuse une heure sans date à la création", async () => {
    await expect(createTask(db, { title: "Appel", due: null, dueTime: "14:30", projectId: null })).rejects.toThrow()
  })

  test("refuse une heure sans date à la mise à jour", async () => {
    const task = await createTask(db, { title: "Appel", due: null, projectId: null })
    await expect(updateTask(db, task.id, { dueTime: "14:30" })).rejects.toThrow()
  })

  test("refuse une heure mal formée", async () => {
    const task = await createTask(db, { title: "Appel", due: "2026-11-07", projectId: null })
    await expect(updateTask(db, task.id, { dueTime: "25:00" })).rejects.toThrow()
  })

  test("efface l’heure quand la date est effacée", async () => {
    const task = await createTask(db, { title: "Appel", due: "2026-11-07", dueTime: "14:30", projectId: null })
    await updateTask(db, task.id, { due: null })
    expect((await reload(task.id))?.dueTime).toBeNull()
  })

  test("garde l’heure quand la date change", async () => {
    const task = await createTask(db, { title: "Appel", due: "2026-11-07", dueTime: "14:30", projectId: null })
    await updateTask(db, task.id, { due: "2026-11-09" })
    expect((await reload(task.id))?.dueTime).toBe("14:30")
  })

  test("garde l’heure sur l’occurrence suivante", async () => {
    const task = await createTask(db, {
      title: "Appel",
      due: "2026-11-07",
      dueTime: "14:30",
      projectId: null,
      recurrence: { unit: "day", interval: 1 },
    })
    await completeTask(db, task.id, "2026-11-07")
    const next = await reload(task.id)
    expect(next?.due).toBe("2026-11-08")
    expect(next?.dueTime).toBe("14:30")
  })
})

describe("fuseau de l’heure d’échéance", () => {
  async function savedIn(id: string, dueTimeZone: string) {
    await db.update(tasks).set({ dueTimeZone }).where(eq(tasks.id, id))
  }

  test("enregistre le fuseau de l’appareil avec l’heure", async () => {
    const task = await createTask(db, { title: "Appel", due: "2026-11-07", dueTime: "14:30", projectId: null })
    expect(task.dueTimeZone).toBe(deviceTimeZone())
    expect((await reload(task.id))?.dueTimeZone).toBe(deviceTimeZone())
  })

  test("n’enregistre aucun fuseau sans heure", async () => {
    const task = await createTask(db, { title: "Appel", due: "2026-11-07", projectId: null })
    expect((await reload(task.id))?.dueTimeZone).toBeNull()
  })

  test("remplace le fuseau quand l’heure change", async () => {
    const task = await createTask(db, { title: "Appel", due: "2026-11-07", dueTime: "14:30", projectId: null })
    await savedIn(task.id, "Asia/Kolkata")
    await updateTask(db, task.id, { dueTime: "16:00" })
    expect(await reload(task.id)).toMatchObject({ dueTime: "16:00", dueTimeZone: deviceTimeZone() })
  })

  test("garde l’heure et le fuseau quand seule la date change", async () => {
    const task = await createTask(db, { title: "Appel", due: "2026-11-07", dueTime: "14:30", projectId: null })
    await savedIn(task.id, "Asia/Kolkata")
    await updateTask(db, task.id, { due: "2026-11-09" })
    expect(await reload(task.id)).toMatchObject({ dueTime: "14:30", dueTimeZone: "Asia/Kolkata" })
  })

  test("efface le fuseau avec l’heure", async () => {
    const task = await createTask(db, { title: "Appel", due: "2026-11-07", dueTime: "14:30", projectId: null })
    await updateTask(db, task.id, { dueTime: null })
    expect(await reload(task.id)).toMatchObject({ dueTime: null, dueTimeZone: null })
  })

  test("efface le fuseau quand la date est effacée", async () => {
    const task = await createTask(db, { title: "Appel", due: "2026-11-07", dueTime: "14:30", projectId: null })
    await updateTask(db, task.id, { due: null })
    expect((await reload(task.id))?.dueTimeZone).toBeNull()
  })
})

describe("report des tâches en retard", () => {
  const NOW = new Date(2026, 10, 7, 14, 30)

  test("reporte à aujourd’hui en gardant une heure encore à venir", async () => {
    const task = await createTask(db, { title: "Appel", due: "2026-11-05", dueTime: "18:00", projectId: null })
    await rescheduleOverdue(db, NOW)
    expect(await reload(task.id)).toMatchObject({ due: "2026-11-07", dueTime: "18:00" })
  })

  test("efface une heure déjà passée aujourd’hui", async () => {
    const task = await createTask(db, { title: "Appel", due: "2026-11-07", dueTime: "09:00", projectId: null })
    const previous = await rescheduleOverdue(db, NOW)
    expect(previous.map((item) => item.id)).toEqual([task.id])
    expect(await reload(task.id)).toMatchObject({ due: "2026-11-07", dueTime: null, dueTimeZone: null })
  })

  test("laisse les tâches à l’heure intactes", async () => {
    const later = await createTask(db, { title: "Soir", due: "2026-11-07", dueTime: "20:00", projectId: null })
    const allDay = await createTask(db, { title: "Jour", due: "2026-11-07", projectId: null })
    expect(await rescheduleOverdue(db, NOW)).toEqual([])
    expect(await reload(later.id)).toMatchObject({ dueTime: "20:00", updatedAt: later.updatedAt })
    expect(await reload(allDay.id)).toMatchObject({ updatedAt: allDay.updatedAt })
  })
})

describe("focus", () => {
  test("met les tâches en focus et renvoie leur état précédent", async () => {
    const first = await createTask(db, { title: "Appel", due: null, projectId: null })
    const second = await createTask(db, { title: "Courses", due: null, projectId: null })
    const previous = await setFocus(db, [first.id, second.id], "2026-11-07")
    expect(previous.map((task) => task.focusDate)).toEqual([null, null])
    expect((await reload(first.id))?.focusDate).toBe("2026-11-07")
    expect((await reload(second.id))?.focusDate).toBe("2026-11-07")
  })

  test("retire les tâches du focus", async () => {
    const task = await createTask(db, { title: "Appel", due: null, projectId: null, focusDate: "2026-11-07" })
    await setFocus(db, [task.id], null)
    expect((await reload(task.id))?.focusDate).toBeNull()
  })

  test("retire le focus de l’occurrence suivante", async () => {
    const task = await createTask(db, {
      title: "Sport",
      due: "2026-11-07",
      projectId: null,
      recurrence: { unit: "day", interval: 1 },
      focusDate: "2026-11-07",
    })
    await completeTask(db, task.id, "2026-11-07")
    expect(await reload(task.id)).toMatchObject({ due: "2026-11-08", focusDate: null })
  })
})

describe("répétition mensuelle", () => {
  const monthly = { unit: "month", interval: 1 } as const

  async function clampedTask() {
    const task = await createTask(db, { title: "Loyer", due: "2026-01-31", projectId: null, recurrence: monthly })
    await completeTask(db, task.id, "2026-01-31")
    return task.id
  }

  test("revient au jour d’origine après un mois court", async () => {
    const id = await clampedTask()
    expect(await reload(id)).toMatchObject({ due: "2026-02-28", recurrence: { ...monthly, anchorDay: 31 } })
    await completeTask(db, id, "2026-02-28")
    expect((await reload(id))?.due).toBe("2026-03-31")
    expect((await reload(id))?.recurrence).toEqual(monthly)
  })

  test("garde le jour d’origine quand la date et la règle ne changent pas", async () => {
    const id = await clampedTask()
    await updateTask(db, id, { title: "Loyer payé", due: "2026-02-28", recurrence: monthly })
    expect((await reload(id))?.recurrence).toEqual({ ...monthly, anchorDay: 31 })
  })

  test("oublie le jour d’origine quand la date change", async () => {
    const id = await clampedTask()
    await updateTask(db, id, { due: "2026-02-27" })
    expect((await reload(id))?.recurrence).toEqual(monthly)
    await completeTask(db, id, "2026-02-27")
    expect((await reload(id))?.due).toBe("2026-03-27")
  })

  test("oublie le jour d’origine quand la règle change", async () => {
    const id = await clampedTask()
    await updateTask(db, id, { recurrence: { unit: "month", interval: 2 } })
    expect((await reload(id))?.recurrence).toEqual({ unit: "month", interval: 2 })
  })

  test("oublie le jour d’origine quand la tâche en retard passe à aujourd’hui", async () => {
    const id = await clampedTask()
    await rescheduleOverdue(db, new Date(2026, 2, 3, 10, 0))
    expect(await reload(id)).toMatchObject({ due: "2026-03-03" })
    expect((await reload(id))?.recurrence).toEqual(monthly)
  })

  test("restaure le jour d’origine à l’annulation", async () => {
    const id = await clampedTask()
    await restoreTasks(db, await completeTask(db, id, "2026-02-28"))
    expect(await reload(id)).toMatchObject({ due: "2026-02-28", recurrence: { ...monthly, anchorDay: 31 } })
  })
})

describe("fin d’une répétition", () => {
  const twice = { unit: "week", interval: 1, weekdays: [1, 4], remaining: 2 } satisfies Task["recurrence"]

  async function seriesTask() {
    return createTask(db, { title: "Piscine", due: "2026-11-02", projectId: null, recurrence: twice })
  }

  test("termine la tâche pour de bon à la dernière occurrence", async () => {
    const task = await seriesTask()
    const subtask = await createSubtask(db, task.id, "Sac")
    await completeTask(db, task.id, "2026-11-02")
    expect(await reload(task.id)).toMatchObject({ due: "2026-11-05", completedAt: null, recurrence: { remaining: 1 } })
    await completeTask(db, task.id, "2026-11-05")
    const finished = await reload(task.id)
    expect(finished).toMatchObject({ due: "2026-11-05", recurrence: { remaining: 1 } })
    expect(finished?.completedAt).not.toBeNull()
    expect((await reload(subtask.id))?.completedAt).not.toBeNull()
  })

  test("annule la dernière occurrence, puis la termine de nouveau", async () => {
    const task = await seriesTask()
    await completeTask(db, task.id, "2026-11-02")
    await restoreTasks(db, await completeTask(db, task.id, "2026-11-05"))
    expect(await reload(task.id)).toMatchObject({ due: "2026-11-05", completedAt: null, recurrence: { remaining: 1 } })
    await completeTask(db, task.id, "2026-11-05")
    expect((await reload(task.id))?.completedAt).not.toBeNull()
  })

  test("s’arrête à la date de fin", async () => {
    const task = await createTask(db, {
      title: "Gouttes",
      due: "2026-11-02",
      projectId: null,
      recurrence: { unit: "day", interval: 1, until: "2026-11-03" },
    })
    await completeTask(db, task.id, "2026-11-02")
    expect((await reload(task.id))?.due).toBe("2026-11-03")
    await completeTask(db, task.id, "2026-11-03")
    expect((await reload(task.id))?.completedAt).not.toBeNull()
  })

  test("garde le jour d’origine quand seule la fin change", async () => {
    const task = await createTask(db, {
      title: "Loyer",
      due: "2026-01-31",
      projectId: null,
      recurrence: { unit: "month", interval: 1 },
    })
    await completeTask(db, task.id, "2026-01-31")
    await updateTask(db, task.id, { recurrence: { unit: "month", interval: 1, until: "2026-12-31" } })
    expect((await reload(task.id))?.recurrence).toEqual({
      unit: "month",
      interval: 1,
      until: "2026-12-31",
      anchorDay: 31,
    })
  })
})

describe("choix d’une répétition", () => {
  const mondays = { unit: "week", interval: 1, weekdays: [1] } satisfies Task["recurrence"]

  test("donne une échéance à une tâche sans date", async () => {
    const task = await createTask(db, { title: "Cours", due: null, projectId: null })
    const previous = await setRecurrence(db, [task.id], mondays, "2026-11-07")
    expect(previous).toMatchObject([{ due: null, recurrence: null }])
    expect(await reload(task.id)).toMatchObject({ due: "2026-11-09", recurrence: mondays })
  })

  test("déplace l’échéance au premier jour de la règle, avec son rappel", async () => {
    const task = await createTask(db, { title: "Cours", due: "2026-11-07", dueTime: "14:30", projectId: null })
    await updateTask(db, task.id, { reminderAt: new Date(2026, 10, 7, 14, 0).toISOString() })
    await setRecurrence(db, [task.id], mondays, "2026-11-01")
    expect(await reload(task.id)).toMatchObject({
      due: "2026-11-09",
      reminderAt: new Date(2026, 10, 9, 14, 0).toISOString(),
    })
  })

  test("garde une échéance déplacée à la main quand seule la fin change", async () => {
    const task = await createTask(db, { title: "Cours", due: "2026-11-10", projectId: null, recurrence: mondays })
    await setRecurrence(db, [task.id], { ...mondays, remaining: 4 }, "2026-11-07")
    expect(await reload(task.id)).toMatchObject({ due: "2026-11-10", recurrence: { ...mondays, remaining: 4 } })
  })

  test("arrête la répétition sans toucher à l’échéance", async () => {
    const task = await createTask(db, { title: "Cours", due: "2026-11-10", projectId: null, recurrence: mondays })
    await setRecurrence(db, [task.id], null)
    expect(await reload(task.id)).toMatchObject({ due: "2026-11-10", recurrence: null })
  })
})

describe("étiquettes", () => {
  test("ajoute et retire une étiquette sur plusieurs tâches", async () => {
    const first = await createTask(db, { title: "Appel", due: null, projectId: null, labels: ["Maison"] })
    const second = await createTask(db, { title: "Courses", due: null, projectId: null, labels: ["Urgent"] })
    const added = await setLabel(db, [first.id, second.id], "maison", true)
    expect(added.map((task) => task.id)).toEqual([second.id])
    expect((await reload(first.id))?.labels).toEqual(["Maison"])
    expect((await reload(second.id))?.labels).toEqual(["Urgent", "maison"])
    await setLabel(db, [first.id, second.id], "MAISON", false)
    expect((await reload(first.id))?.labels).toEqual([])
    expect((await reload(second.id))?.labels).toEqual(["Urgent"])
  })

  test("reprend l’orthographe connue dans l’ajout rapide", async () => {
    await createTask(db, { title: "Appel", due: null, projectId: null, labels: ["Maison"] })
    const parsed = parseQuickAdd("Peindre @maison @neuf", "2026-11-07", "fr")
    const { task } = await addQuickTask(db, parsed, { due: null, projectId: null, sectionId: null, labels: ["Été"] })
    expect(task).toMatchObject({ title: "Peindre", labels: ["Été", "Maison", "neuf"] })
  })
})

describe("actions groupées", () => {
  async function twoTasks() {
    const first = await createTask(db, { title: "Appel", due: "2026-11-07", dueTime: "14:30", projectId: null })
    const second = await createTask(db, { title: "Courses", due: null, projectId: null })
    return [first, second] as const
  }

  test("modifie toutes les tâches et renvoie leur état précédent", async () => {
    const [first, second] = await twoTasks()
    const previous = await updateTasks(db, [first.id, second.id], { priority: 1 })
    expect(previous.map((task) => task.priority)).toEqual([first.priority, second.priority])
    expect((await reload(first.id))?.priority).toBe(1)
    expect((await reload(second.id))?.priority).toBe(1)
  })

  test("efface l’heure de chaque tâche quand la date est effacée", async () => {
    const [first, second] = await twoTasks()
    await updateTasks(db, [first.id, second.id], { due: null })
    expect(await reload(first.id)).toMatchObject({ due: null, dueTime: null, dueTimeZone: null })
  })

  test("termine seulement les tâches ouvertes", async () => {
    const [first, second] = await twoTasks()
    await completeTask(db, second.id)
    const previous = await completeTasks(db, [first.id, second.id])
    expect(previous.map((task) => task.id)).toEqual([first.id])
    expect((await reload(first.id))?.completedAt).not.toBeNull()
  })

  test("ne renvoie pas deux fois une sous-tâche terminée avec son parent", async () => {
    const parent = await createTask(db, { title: "Projet", due: null, projectId: null })
    const subtask = await createSubtask(db, parent.id, "Étape")
    const previous = await completeTasks(db, [parent.id, subtask.id])
    expect(previous.map((task) => task.id)).toEqual([parent.id, subtask.id])
  })

  test("rouvre seulement les tâches terminées", async () => {
    const [first, second] = await twoTasks()
    await completeTask(db, first.id)
    const previous = await reopenTasks(db, [first.id, second.id])
    expect(previous.map((task) => task.id)).toEqual([first.id])
    expect((await reload(first.id))?.completedAt).toBeNull()
  })

  test("supprime les tâches et leurs sous-tâches", async () => {
    const [first, second] = await twoTasks()
    const subtask = await createSubtask(db, first.id, "Étape")
    const previous = await deleteTasks(db, [first.id, second.id])
    expect(previous.map((task) => task.id).sort()).toEqual([first.id, second.id, subtask.id].sort())
    expect(await reload(first.id)).toBeNull()
    expect(await reload(subtask.id)).toBeNull()
  })

  test("restaure les tâches supprimées en groupe", async () => {
    const [first, second] = await twoTasks()
    await restoreTasks(db, await deleteTasks(db, [first.id, second.id]))
    expect(await reload(first.id)).not.toBeNull()
    expect(await reload(second.id)).not.toBeNull()
  })
})

describe("ordre manuel", () => {
  let createdCount = 0

  async function taskAt(title: string, position: number, projectId: string | null = null, sectionId?: string) {
    const task = await createTask(db, { title, due: null, projectId, sectionId })
    createdCount += 1
    const createdAt = `2026-01-01T00:00:${String(createdCount).padStart(2, "0")}.000Z`
    await db.update(tasks).set({ position, createdAt, syncVersion: 1 }).where(eq(tasks.id, task.id))
    return task.id
  }

  async function titlesInOrder(projectId?: string) {
    const all = await listAllTasks(db)
    const kept = projectId === undefined ? all : all.filter((task) => task.projectId === projectId)
    return sortManually(kept).map((task) => task.title)
  }

  async function writtenTitles() {
    const rows = await db.select().from(tasks)
    return rows.filter((row) => row.syncVersion === null).map((row) => row.title)
  }

  test("ordonne le focus quand des projets partagent une position", async () => {
    const a = await taskAt("A", 0, "p1")
    const b = await taskAt("B", 0, "p2")
    const c = await taskAt("C", 0, "p3")
    await reorderAmong(db, [c, a, b])
    expect(await titlesInOrder()).toEqual(["C", "A", "B"])
    expect(await writtenTitles()).toEqual(["C"])
  })

  test("garde l’ordre du projet quand une autre tâche du focus bouge", async () => {
    const a = await taskAt("A", 0, "p1")
    await taskAt("A2", 1, "p1")
    const a3 = await taskAt("A3", 2, "p1")
    const b = await taskAt("B", 5, "p2")
    await reorderAmong(db, [b, a, a3])
    expect(await titlesInOrder("p1")).toEqual(["A", "A2", "A3"])
  })

  test("garde la place des tâches masquées", async () => {
    const a = await taskAt("A", 0)
    await taskAt("Masquée", 1)
    const b = await taskAt("B", 2)
    const c = await taskAt("C", 3)
    await reorderTasks(db, [c, a, b])
    expect(await titlesInOrder()).toEqual(["C", "A", "Masquée", "B"])
    expect(await writtenTitles()).toEqual(["C"])
  })

  test("place une tâche venue d’une autre section", async () => {
    const a = await taskAt("A", 0, "p1", "s1")
    await taskAt("Masquée", 1, "p1", "s1")
    const b = await taskAt("B", 2, "p1", "s1")
    const moved = await taskAt("Déplacée", 0, "p1", "s2")
    await updateTask(db, moved, { sectionId: "s1" })
    await reorderTasks(db, [a, moved, b])
    expect(await titlesInOrder()).toEqual(["A", "Déplacée", "Masquée", "B"])
  })

  test("ignore les tâches supprimées et n’écrit rien sans changement", async () => {
    const a = await taskAt("A", 0)
    const b = await taskAt("B", 1)
    await reorderTasks(db, [a, "inconnue", b])
    await reorderTasks(db, [])
    expect(await writtenTitles()).toEqual([])
  })
})
