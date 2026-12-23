import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { type Db, tasks } from "@tickleaf/db"
import { eq } from "@tickleaf/db/orm"
import { setCurrentAccount } from "@/lib/account/current-account"
import { setLocalDatabase } from "@/lib/local-db/current-database"
import { completeTask, createTask, deleteTasks, updateTask } from "@/lib/services/tasks"
import { createMemoryDb, directAccess } from "@/lib/test-support/memory-db"
import { restoreWindow, runOn } from "@/lib/test-support/tauri-window"
import { notificationId } from "./reminder-plan"
import { cancelUnstoredReminders, forgetUnstoredReminders } from "./unstored-reminders"

const originalStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage")
const cancelled: number[][] = []
let stored = new Map<string, string>()
let db: Db

function openAccount(id: string): void {
  setCurrentAccount({ id, label: "", createdAt: "", serverUrl: null, seedPending: false })
}

function runOnPhone(platform: string): void {
  runOn(platform, (command, args) => {
    if (command === "plugin:notification|cancel") cancelled.push((args as { notifications: number[] }).notifications)
    return null
  })
}

async function taskWithReminder(title: string): Promise<string> {
  const { id } = await createTask(db, { title, due: "2030-01-02", dueTime: "09:00", projectId: null })
  await updateTask(db, id, { reminderAt: "2030-01-02T08:00:00.000Z" })
  return id
}

beforeEach(async () => {
  stored = new Map<string, string>()
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => stored.set(key, value),
      removeItem: (key: string) => stored.delete(key),
    },
  })
  db = await createMemoryDb()
  setLocalDatabase({ isNew: false, run: directAccess(db), flush: async () => {}, erase: async () => {} })
  openAccount("a")
  runOnPhone("android")
  cancelled.length = 0
})

afterEach(() => {
  restoreWindow()
  if (originalStorage) Object.defineProperty(globalThis, "localStorage", originalStorage)
  else Reflect.deleteProperty(globalThis, "localStorage")
})

describe("rappels donnés à Android par la version 0.9.0", () => {
  test("fait taire ceux des tâches terminées, supprimées ou sans rappel, et garde les autres", async () => {
    await taskWithReminder("Gardée")
    const [done, deleted, removed] = [
      await taskWithReminder("Terminée"),
      await taskWithReminder("Supprimée"),
      await taskWithReminder("Sans rappel"),
    ]
    await completeTask(db, done)
    await deleteTasks(db, [deleted])
    await updateTask(db, removed, { reminderAt: null })
    await cancelUnstoredReminders()
    expect(cancelled.flat().sort()).toEqual([done, deleted, removed].map(notificationId).sort())
  })

  test("laisse les tâches partagées, dont le rappel est rangé ailleurs", async () => {
    const id = await taskWithReminder("Partagée")
    await db.update(tasks).set({ spaceId: "s", reminderAt: null }).where(eq(tasks.id, id))
    await cancelUnstoredReminders()
    expect(cancelled).toEqual([])
  })

  test("ne le fait qu’une fois par compte", async () => {
    await createTask(db, { title: "Sans rappel", projectId: null, due: null })
    await Promise.all([cancelUnstoredReminders(), cancelUnstoredReminders()])
    await cancelUnstoredReminders()
    expect(cancelled).toHaveLength(1)
    openAccount("b")
    await cancelUnstoredReminders()
    expect(cancelled).toHaveLength(2)
  })

  test("ne garde rien d’un compte retiré de l’appareil", async () => {
    await cancelUnstoredReminders()
    expect(stored.size).toBe(1)
    forgetUnstoredReminders("a")
    expect(stored.size).toBe(0)
  })

  test("recommence plus tard après un échec, sans empêcher les rappels suivants", async () => {
    await createTask(db, { title: "Sans rappel", projectId: null, due: null })
    runOn("android", () => {
      throw new Error("indisponible")
    })
    await cancelUnstoredReminders()
    runOnPhone("android")
    await cancelUnstoredReminders()
    expect(cancelled).toHaveLength(1)
  })

  test("ne concerne pas l’ordinateur", async () => {
    await createTask(db, { title: "Sans rappel", projectId: null, due: null })
    runOnPhone("macos")
    await cancelUnstoredReminders()
    expect(cancelled).toEqual([])
  })
})
