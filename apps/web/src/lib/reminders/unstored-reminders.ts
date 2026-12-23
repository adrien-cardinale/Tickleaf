import { cancel } from "@tauri-apps/plugin-notification"
import { getCurrentAccount } from "@/lib/account/current-account"
import { getLocalDatabase } from "@/lib/local-db/current-database"
import { isAndroid } from "@/lib/runtime"
import { listTaskIdsWithoutReminder } from "@/lib/services/tasks"
import { notificationId } from "./reminder-plan"

const DONE_KEY_PREFIX = "tickleaf.unstored-reminders-cancelled."
// Android handles a call at once on its main thread: a long list in one call would freeze the screen.
const CANCELLED_PER_CALL = 100

const doneKey = (accountId: string) => `${DONE_KEY_PREFIX}${accountId}`

let running: Promise<void> | null = null

async function cancelOnce(): Promise<void> {
  const key = doneKey(getCurrentAccount().id)
  if (localStorage.getItem(key) !== null) return
  const ids = (await getLocalDatabase().run(listTaskIdsWithoutReminder)).map(notificationId)
  for (let start = 0; start < ids.length; start += CANCELLED_PER_CALL) {
    await cancel(ids.slice(start, start + CANCELLED_PER_CALL))
  }
  localStorage.setItem(key, "1")
}

/**
 * Up to 0.9.0, reminders were given to Android without being stored, so the plugin cannot list them. Their alarms
 * carry the id of the task, which is enough to cancel, once per account, those that must no longer ring. The
 * reminders still wanted are set again under the same id, which replaces the old alarm.
 */
export function cancelUnstoredReminders(): Promise<void> {
  if (!isAndroid()) return Promise.resolve()
  running ??= cancelOnce()
    .catch((error: unknown) => console.error("Impossible d’annuler les rappels de l’ancienne version", error))
    .finally(() => {
      running = null
    })
  return running
}

/** Leaves no trace of an account removed from this device. */
export function forgetUnstoredReminders(accountId: string): void {
  localStorage.removeItem(doneKey(accountId))
}
