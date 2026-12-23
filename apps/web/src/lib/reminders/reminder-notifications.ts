import {
  cancel,
  isPermissionGranted,
  pending,
  requestPermission,
  Schedule,
  sendNotification,
} from "@tauri-apps/plugin-notification"
import { isIosNotificationGranted, notifyOnIos, requestIosNotifications, syncIosReminders } from "@/lib/ios-native"
import { isAndroid, isIos, isTauri } from "@/lib/runtime"
import { nearestReminders, type Reminder, reminderSignature } from "./reminder-plan"

const MAX_TIMER_DELAY_MS = 2 ** 31 - 1
// iOS keeps 64 scheduled notifications per app and drops the others without a word.
const IOS_PENDING_LIMIT = 64

const scheduledSignatures = new Map<number, string>()
const desktopTimers = new Map<number, ReturnType<typeof setTimeout>>()
let iosSignature: string | null = null
let iosSync: Promise<void> = Promise.resolve()

async function isNotificationAllowed(): Promise<boolean> {
  return isIos() ? isIosNotificationGranted() : isPermissionGranted()
}

export async function ensureNotificationPermission(): Promise<boolean> {
  if (!isTauri()) return false
  if (await isNotificationAllowed()) return true
  return isIos() ? requestIosNotifications() : (await requestPermission()) === "granted"
}

export async function notifyNow(title: string, body: string): Promise<void> {
  if (isIos()) await notifyOnIos(title, body)
  else sendNotification({ title, body })
}

function isScheduled(reminder: Reminder): boolean {
  return scheduledSignatures.get(reminder.id) === reminderSignature(reminder)
}

async function scheduleOnAndroid(reminders: readonly Reminder[]): Promise<void> {
  const wanted = new Set(reminders.map((reminder) => reminder.id))
  const stale = (await pending()).map((notification) => notification.id).filter((id) => !wanted.has(id))
  if (stale.length > 0) await cancel(stale)
  for (const id of stale) scheduledSignatures.delete(id)
  for (const reminder of reminders) {
    if (isScheduled(reminder)) continue
    sendNotification({
      id: reminder.id,
      title: reminder.title,
      body: reminder.body,
      schedule: Schedule.at(reminder.at, false, true),
    })
    scheduledSignatures.set(reminder.id, reminderSignature(reminder))
  }
}

async function replaceIosReminders(reminders: readonly Reminder[]): Promise<void> {
  const nearest = nearestReminders(reminders, IOS_PENDING_LIMIT)
  const signature = nearest.map((reminder) => `${reminder.id}|${reminderSignature(reminder)}`).join("\n")
  if (signature === iosSignature) return
  iosSignature = null
  await syncIosReminders(nearest)
  iosSignature = signature
}

function scheduleOnIos(reminders: readonly Reminder[]): Promise<void> {
  const run = () => replaceIosReminders(reminders)
  iosSync = iosSync.then(run, run)
  return iosSync
}

// A reminder set on another device never went through the permission request of this one.
async function scheduleWhenAllowedOnIos(reminders: readonly Reminder[]): Promise<void> {
  const allowed = reminders.length > 0 ? await ensureNotificationPermission() : await isNotificationAllowed()
  if (allowed) await scheduleOnIos(reminders)
}

function clearDesktopTimer(id: number): void {
  clearTimeout(desktopTimers.get(id))
  desktopTimers.delete(id)
  scheduledSignatures.delete(id)
}

function scheduleOnDesktop(reminders: readonly Reminder[], now: Date): void {
  const wanted = new Set(reminders.map((reminder) => reminder.id))
  for (const id of desktopTimers.keys()) if (!wanted.has(id)) clearDesktopTimer(id)
  for (const reminder of reminders) {
    if (isScheduled(reminder)) continue
    const delay = reminder.at.getTime() - now.getTime()
    if (delay > MAX_TIMER_DELAY_MS) continue
    clearDesktopTimer(reminder.id)
    const timer = setTimeout(() => {
      clearDesktopTimer(reminder.id)
      sendNotification({ title: reminder.title, body: reminder.body })
    }, delay)
    desktopTimers.set(reminder.id, timer)
    scheduledSignatures.set(reminder.id, reminderSignature(reminder))
  }
}

export async function scheduleReminders(reminders: readonly Reminder[], now: Date): Promise<void> {
  if (!isTauri()) return
  if (isIos()) return scheduleWhenAllowedOnIos(reminders)
  if (!(await isNotificationAllowed())) return
  if (isAndroid()) await scheduleOnAndroid(reminders)
  else scheduleOnDesktop(reminders, now)
}
