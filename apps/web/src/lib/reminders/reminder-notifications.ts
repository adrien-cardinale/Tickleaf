import { invoke } from "@tauri-apps/api/core"
import {
  cancel,
  isPermissionGranted,
  type PendingNotification,
  pending,
  requestPermission,
  Schedule,
  sendNotification,
} from "@tauri-apps/plugin-notification"
import { isIosNotificationGranted, notifyOnIos, requestIosNotifications, syncIosReminders } from "@/lib/ios-native"
import { isAndroid, isIos, isTauri } from "@/lib/runtime"
import { checkExactAlarms } from "./exact-alarms"
import { nearestReminders, type Reminder, reminderSignature } from "./reminder-plan"

const MAX_TIMER_DELAY_MS = 2 ** 31 - 1
const LONGEST_ANDROID_DELAY_MS = 2 * 60 * 60_000
// iOS keeps 64 scheduled notifications per app and drops the others without a word.
const IOS_PENDING_LIMIT = 64

const scheduledSignatures = new Map<number, string>()
const desktopTimers = new Map<number, ReturnType<typeof setTimeout>>()
let iosSignature: string | null = null
let mobileSync: Promise<void> = Promise.resolve()
let permissionRequest: Promise<boolean> | null = null

async function isNotificationAllowed(): Promise<boolean> {
  return isIos() ? isIosNotificationGranted() : isPermissionGranted()
}

async function requestNotifications(): Promise<boolean> {
  return isIos() ? requestIosNotifications() : (await requestPermission()) === "granted"
}

// Choosing a reminder asks, and the scheduler comes a second later: both must wait for the one answer.
// Seen on iOS: with a second request while the question is on screen, the reminder waited for the next launch.
function requestNotificationsOnce(): Promise<boolean> {
  permissionRequest ??= requestNotifications().finally(() => {
    permissionRequest = null
  })
  return permissionRequest
}

export async function ensureNotificationPermission(): Promise<boolean> {
  if (!isTauri()) return false
  return (await isNotificationAllowed()) || requestNotificationsOnce()
}

export async function notifyNow(title: string, body: string): Promise<void> {
  if (isIos()) await notifyOnIos(title, body)
  else sendNotification({ title, body })
}

function isScheduled(reminder: Reminder): boolean {
  return scheduledSignatures.get(reminder.id) === reminderSignature(reminder)
}

async function areAlarmsExact(): Promise<boolean> {
  try {
    return (await checkExactAlarms())?.allowed ?? false
  } catch (error) {
    console.error("État des alarmes exactes inconnu", error)
    return false
  }
}

// `sendNotification` does not store what it schedules: the plugin could then neither list it, nor cancel it,
// nor set it again after a restart. `batch` stores the text given in `sourceJson`. A restart after the due time
// stores the `sourceJson` of that text in its turn, hence the second level.
function storedNotification({ id, title, body, at }: Reminder) {
  const notification = { id, title, body, schedule: Schedule.at(at, false, true) }
  const saved = { ...notification, sourceJson: JSON.stringify(notification) }
  return { ...notification, sourceJson: JSON.stringify(saved) }
}

/** An inexact alarm can ring up to an hour late, a little more when the phone sleeps: it is not to be cancelled yet. */
function isStillExpected({ schedule }: PendingNotification, now: Date): boolean {
  if (!schedule.at) return false
  const late = now.getTime() - new Date(schedule.at.date).getTime()
  return late >= 0 && late < LONGEST_ANDROID_DELAY_MS
}

// One at a time: an older list that ends last would undo the newer one.
function oneAtATime(run: () => Promise<void>): Promise<void> {
  mobileSync = mobileSync.then(run, run)
  return mobileSync
}

async function cancelStaleOnAndroid(reminders: readonly Reminder[], now: Date): Promise<void> {
  const wanted = new Set(reminders.map((reminder) => reminder.id))
  const stale = (await pending())
    .filter((notification) => !wanted.has(notification.id) && !isStillExpected(notification, now))
    .map((notification) => notification.id)
  if (stale.length > 0) await cancel(stale)
  for (const id of stale) scheduledSignatures.delete(id)
}

async function replaceAndroidReminders(reminders: readonly Reminder[], now: Date): Promise<void> {
  // Whatever happens to the old reminders, the new ones must ring.
  await cancelStaleOnAndroid(reminders, now).catch((error: unknown) =>
    console.error("Impossible d’annuler les anciens rappels", error),
  )
  // An alarm keeps the precision it was set with: when the switch of Android changes, all are set again.
  const isExact = await areAlarmsExact()
  const signatureOf = (reminder: Reminder) => `${reminderSignature(reminder)}|${isExact}`
  const changed = reminders.filter((reminder) => scheduledSignatures.get(reminder.id) !== signatureOf(reminder))
  if (changed.length === 0) return
  await invoke("plugin:notification|batch", { notifications: changed.map(storedNotification) })
  for (const reminder of changed) scheduledSignatures.set(reminder.id, signatureOf(reminder))
}

async function replaceIosReminders(reminders: readonly Reminder[]): Promise<void> {
  const nearest = nearestReminders(reminders, IOS_PENDING_LIMIT)
  const signature = nearest.map((reminder) => `${reminder.id}|${reminderSignature(reminder)}`).join("\n")
  if (signature === iosSignature) return
  iosSignature = null
  await syncIosReminders(nearest)
  iosSignature = signature
}

// A reminder set on another device never went through the permission request of this one.
async function scheduleWhenAllowedOnIos(reminders: readonly Reminder[]): Promise<void> {
  const allowed = reminders.length > 0 ? await ensureNotificationPermission() : await isNotificationAllowed()
  if (allowed) await oneAtATime(() => replaceIosReminders(reminders))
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
  if (!(await (permissionRequest ?? isNotificationAllowed()))) return
  if (isAndroid()) await oneAtATime(() => replaceAndroidReminders(reminders, now))
  else scheduleOnDesktop(reminders, now)
}
