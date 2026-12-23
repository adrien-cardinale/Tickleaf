import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { restoreWindow, runOn } from "@/lib/test-support/tauri-window"
import { ensureNotificationPermission, scheduleReminders } from "./reminder-notifications"
import type { Reminder } from "./reminder-plan"

const calls: { command: string; args: unknown }[] = []

const NOW = new Date("2026-03-01T08:00:00Z")

function reminders(count: number, title: string): Reminder[] {
  return Array.from({ length: count }, (_, index) => ({
    id: index,
    title,
    body: "",
    at: new Date(NOW.getTime() + (count - index) * 60_000),
  }))
}

afterEach(restoreWindow)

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
    calls.length = 0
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

  test("programme le rappel dès que la personne répond, sans poser la question deux fois", async () => {
    const question = Promise.withResolvers<NotificationPermission>()
    let questions = 0
    const requestPermission = () => {
      questions += 1
      return question.promise
    }
    runOn("android", (command, args) =>
      command.endsWith("|is_permission_granted") ? null : answerOnAndroid(command, args),
    )
    Object.assign(window, { Notification: { permission: "default", requestPermission } })
    const asked = [ensureNotificationPermission(), ensureNotificationPermission()]
    await Bun.sleep(0)
    const scheduled = scheduleReminders(reminders(1, "Première fois"), NOW)
    await Bun.sleep(0)
    expect(sent()).toEqual([])
    question.resolve("granted")
    expect(await Promise.all(asked)).toEqual([true, true])
    await scheduled
    expect(questions).toBe(1)
    expect(sent()).toHaveLength(1)
  })
})
