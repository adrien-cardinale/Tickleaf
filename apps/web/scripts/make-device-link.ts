// First: the other modules read the texts as soon as they load.
import "@/lib/test-support/french-labels"

import { toIsoDate } from "@tickleaf/core"
import { buildDeviceLink } from "@/lib/crypto/device-link"
import { labels } from "@/lib/labels"
import { createTask } from "@/lib/services/tasks"
import { parseServerUrl } from "@/lib/sync/server-url"
import { openDevice, SERVER_URL, syncDevice } from "@/lib/test-support/space-devices"

/** Puts an account with a task on a running server and prints the link that pairs the app with it, for the UI tests. */
async function makeDeviceLink(serverUrl: string): Promise<string> {
  const device = await openDevice((url, init) => fetch(String(url).replace(SERVER_URL, serverUrl), init))
  await createTask(device.db, { title: "Call the school", due: toIsoDate(new Date()), projectId: null })
  await syncDevice(device)
  return buildDeviceLink(device.masterKey, serverUrl)
}

const serverUrl = parseServerUrl(process.argv[2] ?? "")
if (serverUrl === null) throw new Error(labels.onboarding.invalidServer)
console.log(await makeDeviceLink(serverUrl))
process.exit(0)
