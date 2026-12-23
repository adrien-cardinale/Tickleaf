import { getLocalDatabase } from "@/lib/local-db/current-database"
import { scheduleReminders } from "@/lib/reminders/reminder-notifications"
import { forgetUnstoredReminders } from "@/lib/reminders/unstored-reminders"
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

export async function removeAccountFromDevice(): Promise<void> {
  await stopSync()
  await getLocalDatabase().erase()
  await cancelReminders()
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
  await getLocalDatabase().flush()
  window.location.reload()
}

export async function switchAccount(id: string): Promise<void> {
  await setActiveAccount(id)
  await reloadOnActiveAccount()
}
