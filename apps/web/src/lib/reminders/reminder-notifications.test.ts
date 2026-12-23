import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { restoreWindow, runOn } from "@/lib/test-support/tauri-window"
import { ensureNotificationPermission, scheduleReminders } from "./reminder-notifications"
import type { Reminder } from "./reminder-plan"

type Call = { command: string; args: unknown }

const calls: Call[] = []
let permission = "granted"

function answer(command: string, args: unknown): unknown {
  calls.push({ command, args })
  if (command === "plugin:ios-native|check_permissions") return { notifications: permission }
  if (command !== "plugin:ios-native|request_permissions") return null
  permission = "granted"
  return { notifications: permission }
}

const NOW = new Date("2026-03-01T08:00:00Z")

function reminders(count: number, title = "Tâche"): Reminder[] {
  return Array.from({ length: count }, (_, index) => ({
    id: index,
    title,
    body: "",
    at: new Date(NOW.getTime() + (count - index) * 60_000),
  }))
}

function synced(): { id: number; at: number }[][] {
  return calls
    .filter(({ command }) => command === "plugin:ios-native|sync_reminders")
    .map(({ args }) => (args as { reminders: { id: number; at: number }[] }).reminders)
}

afterEach(restoreWindow)

beforeEach(() => {
  runOn("ios", answer)
  calls.length = 0
  permission = "granted"
})

describe("rappels sur iPhone", () => {
  test("confie à iOS les 64 rappels les plus proches, à leur heure exacte", async () => {
    await scheduleReminders(reminders(70), NOW)
    const [sent] = synced()
    expect(sent).toHaveLength(64)
    expect(sent?.[0]).toMatchObject({ id: 69, at: NOW.getTime() + 60_000 })
    expect(sent?.at(-1)).toMatchObject({ id: 6 })
  })

  test("ne renvoie pas une liste inchangée", async () => {
    await scheduleReminders(reminders(2, "Une fois"), NOW)
    await scheduleReminders(reminders(2, "Une fois"), NOW)
    expect(synced()).toHaveLength(1)
  })

  test("retire tout quand plus rien ne doit sonner", async () => {
    await scheduleReminders(reminders(1, "Seul"), NOW)
    await scheduleReminders([], NOW)
    expect(synced().at(-1)).toEqual([])
  })

  test("demande l’autorisation seulement quand un rappel l’attend", async () => {
    permission = "prompt"
    await scheduleReminders([], NOW)
    expect(calls.map(({ command }) => command)).toEqual(["plugin:ios-native|check_permissions"])
    await scheduleReminders(reminders(3, "Reçu"), NOW)
    expect(calls.map(({ command }) => command)).toContain("plugin:ios-native|request_permissions")
    expect(synced()).toHaveLength(1)
  })

  test("programme le rappel dès que la personne répond, même si deux demandes se suivent", async () => {
    permission = "prompt"
    const question = Promise.withResolvers<unknown>()
    runOn("ios", (command, args) => {
      const isSecond = calls.some((call) => call.command === command)
      const reply = answer(command, args)
      if (command !== "plugin:ios-native|request_permissions") return reply
      permission = "prompt"
      return isSecond ? { notifications: "denied" } : question.promise
    })
    const asked = ensureNotificationPermission()
    const scheduled = scheduleReminders(reminders(1, "Première fois"), NOW)
    await Bun.sleep(0)
    expect(synced()).toEqual([])
    question.resolve({ notifications: "granted" })
    await Promise.all([asked, scheduled])
    expect(synced()).toHaveLength(1)
  })
})
