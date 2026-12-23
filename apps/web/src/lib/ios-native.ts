import { invoke } from "@tauri-apps/api/core"
import type { Reminder } from "@/lib/reminders/reminder-plan"

type PermissionState = "granted" | "denied" | "prompt"
type NotificationPermission = { notifications: PermissionState }

function call<Result>(command: string, args?: Record<string, unknown>): Promise<Result> {
  return invoke<Result>(`plugin:ios-native|${command}`, args)
}

export async function isIosNotificationGranted(): Promise<boolean> {
  return (await call<NotificationPermission>("check_permissions")).notifications === "granted"
}

/** iOS only asks once: a later call returns the answer already given. */
export async function requestIosNotifications(): Promise<boolean> {
  return (await call<NotificationPermission>("request_permissions")).notifications === "granted"
}

/** Replaces every reminder iOS holds by these ones. */
export function syncIosReminders(reminders: readonly Reminder[]): Promise<void> {
  return call("sync_reminders", {
    reminders: reminders.map((reminder) => ({ ...reminder, at: reminder.at.getTime() })),
  })
}

export function notifyOnIos(title: string, body: string): Promise<void> {
  return call("notify", { title, body })
}

/** Resolves to false when the share sheet is dismissed without choosing anything. */
export function shareFileOnIos(fileName: string, content: Uint8Array): Promise<boolean> {
  return invoke<boolean>("plugin:ios-native|share_file", content, {
    headers: { "file-name": encodeURIComponent(fileName) },
  })
}

export function tapFeedbackOnIos(): void {
  call("tap_feedback").catch((error: unknown) => console.warn("Retour haptique impossible", error))
}
