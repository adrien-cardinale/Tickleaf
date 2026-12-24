import { APP, check, shell } from "./device"

const TRANSPORT = "com.android.localtransport/.LocalTransport"
// The local transport keeps a single backup, under this number.
const RESTORE_TOKEN = 1

export const BACKUP_DONE = "Success"
export const BACKUP_REFUSED = "Backup is not allowed"

/** The answer of Android for one app, from the output of `bmgr backupnow`. */
export function backupResult(output: string, app: string): string | undefined {
  const prefix = `Package ${app} with result: `
  const line = output.split("\n").find((candidate) => candidate.startsWith(prefix))
  return line?.slice(prefix.length).trim()
}

/** Android sends its backups to a folder of the phone, as if it were the cloud or another phone. */
export async function useLocalBackups(destination: "cloud" | "other phone"): Promise<void> {
  const isTransfer = destination === "other phone"
  await shell(`settings put secure backup_local_transport_parameters is_device_transfer=${isTransfer}`)
  await shell("bmgr enable true")
  await shell(`bmgr transport ${TRANSPORT}`)
  const transports = await shell("bmgr list transports")
  check(transports.includes(`* ${TRANSPORT}`), `The local transport is not the current one:\n${transports}`)
}

/** Do not stop the app by force before: Android then leaves it out, whatever its manifest says. */
export async function backUp(): Promise<string> {
  const output = await shell(`bmgr backupnow ${APP}`)
  console.log(output)
  return backupResult(output, APP) ?? output
}

export async function restoreBackup(): Promise<void> {
  const output = await shell(`bmgr restore ${RESTORE_TOKEN} ${APP}`)
  console.log(output)
  check(output.includes("restoreFinished: 0"), "Android did not restore the app")
}

export async function stopBackups(): Promise<void> {
  await shell("settings delete secure backup_local_transport_parameters")
  await shell("bmgr enable false")
}
