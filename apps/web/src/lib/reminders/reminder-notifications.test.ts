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

type Sent = { id: number; title: string; schedule: { at: { date: string } }; sourceJson: string }

describe("rappels sur Android", () => {
  let waiting: { id: number; schedule: { at: { date: string } } }[] = []
  let isExact = false

  function answerOnAndroid(command: string, args: unknown): unknown {
    calls.push({ command, args })
    if (command === "plugin:geofence|check_exact_alarms") return { allowed: isExact, hasSwitch: true }
    if (command === "plugin:notification|get_pending") return waiting
    return null
  }

  const argsOf = (command: string) => calls.filter((call) => call.command === command).map(({ args }) => args)
  const sent = () =>
    argsOf("plugin:notification|batch").map((args) => (args as { notifications: Sent[] }).notifications)
  const at = (minutes: number) => ({ at: { date: new Date(NOW.getTime() + minutes * 60_000).toISOString() } })

  beforeEach(() => {
    runOn("android", answerOnAndroid)
    Object.assign(window, { Notification: { permission: "granted" } })
    waiting = []
    isExact = false
  })

  test("confie les rappels de façon à pouvoir les retrouver après un redémarrage", async () => {
    await scheduleReminders(reminders(2, "Gardé"), NOW)
    const [notifications = []] = sent()
    expect(notifications).toHaveLength(2)
    const reminder = {
      id: 1,
      title: "Gardé",
      body: "",
      schedule: { at: { ...at(1).at, repeating: false, allowWhileIdle: true } },
    }
    const { sourceJson, ...saved } = JSON.parse(notifications[1]?.sourceJson ?? "")
    expect(saved).toEqual(reminder)
    expect(JSON.parse(sourceJson)).toEqual(reminder)
  })

  test("ne reprogramme pas une liste inchangée", async () => {
    await scheduleReminders(reminders(2, "Une seule fois"), NOW)
    await scheduleReminders(reminders(2, "Une seule fois"), NOW)
    expect(sent()).toHaveLength(1)
  })

  test("reprogramme tout quand l’autorisation change, accordée comme retirée", async () => {
    await scheduleReminders(reminders(2, "À l’heure"), NOW)
    isExact = true
    await scheduleReminders(reminders(2, "À l’heure"), NOW)
    isExact = false
    await scheduleReminders(reminders(2, "À l’heure"), NOW)
    expect(sent().map((notifications) => notifications.length)).toEqual([2, 2, 2])
  })

  test("programme même si l’état de l’autorisation est illisible", async () => {
    runOn("android", (command, args) => {
      if (command === "plugin:geofence|check_exact_alarms") throw new Error("indisponible")
      return answerOnAndroid(command, args)
    })
    Object.assign(window, { Notification: { permission: "granted" } })
    await scheduleReminders(reminders(1, "Quand même"), NOW)
    expect(sent()).toHaveLength(1)
  })

  test("programme un rappel même si la liste de ceux en attente est illisible", async () => {
    runOn("android", (command, args) => (command.endsWith("|get_pending") ? [{}] : answerOnAndroid(command, args)))
    Object.assign(window, { Notification: { permission: "granted" } })
    await scheduleReminders(reminders(1, "Malgré tout"), NOW)
    expect(sent()).toHaveLength(1)
  })

  test("annule un rappel retiré, mais pas celui qu’Android tarde à faire sonner", async () => {
    waiting = [
      { id: 501, schedule: at(30) },
      { id: 502, schedule: at(-5) },
      { id: 503, schedule: at(-24 * 60) },
    ]
    await scheduleReminders([], NOW)
    expect(argsOf("plugin:notification|cancel")).toEqual([{ notifications: [501, 503] }])
  })
})
