import { stopFileSync } from "@/lib/files/file-sync-store"
import { getLocalDatabase } from "@/lib/local-db/current-database"
import { clearGeofences } from "@/lib/places/geofence-plugin"
import { scheduleReminders } from "@/lib/reminders/reminder-notifications"
import { forgetUnstoredReminders } from "@/lib/reminders/unstored-reminders"
import { isAndroid } from "@/lib/runtime"
import { deleteServerAccount, stopSync } from "@/lib/sync/sync-store"
import { removeAccount, setActiveAccount } from "./accounts"
import { getCurrentAccount } from "./current-account"

async function cancelReminders(): Promise<void> {
  try {
    await scheduleReminders([], new Date())
  } catch (error) {
    console.error("Impossible d’annuler les rappels", error)
  }
}

// Android keeps the zones and their task titles until it is told otherwise: the app may not open again.
async function clearPlaceAlerts(): Promise<void> {
  if (!isAndroid()) return
  try {
    await clearGeofences()
  } catch (error) {
    console.error("Impossible de retirer les alertes de lieu", error)
  }
}

export async function removeAccountFromDevice(): Promise<void> {
  await stopSync()
  await stopFileSync()
  await getLocalDatabase().erase()
  await cancelReminders()
  await clearPlaceAlerts()
  const { id } = getCurrentAccount()
  forgetUnstoredReminders(id)
  await removeAccount(id)
  window.location.reload()
}

export async function deleteAccountEverywhere(): Promise<void> {
  await deleteServerAccount()
  await removeAccountFromDevice()
}

export async function reloadOnActiveAccount(): Promise<void> {
  await stopSync()
  await stopFileSync()
  await getLocalDatabase().flush()
  await clearPlaceAlerts()
  window.location.reload()
}

export async function switchAccount(id: string): Promise<void> {
  await setActiveAccount(id)
  await reloadOnActiveAccount()
}
