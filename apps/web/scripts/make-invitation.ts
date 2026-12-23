// First: the other modules read the texts as soon as they load.
import "@/lib/test-support/french-labels"

import { labels } from "@/lib/labels"
import { createProject } from "@/lib/services/projects"
import { createTask } from "@/lib/services/tasks"
import { createInvite, createSpace, shareProject } from "@/lib/sharing"
import { parseServerUrl } from "@/lib/sync/server-url"
import { openDevice, syncDevice } from "@/lib/test-support/space-devices"

/** Shares a list on a running server and prints the link that invites the app to it, for the iOS UI tests. */
async function makeInvitation(serverUrl: string): Promise<string> {
  const ana = await openDevice(fetch, undefined, false)
  const { db, masterKey, remote } = ana
  const space = await createSpace(db, { name: "Family", memberName: "Ana", serverUrl, masterKey })
  const list = await createProject(db, "Groceries")
  await createTask(db, { title: "Bread", due: null, projectId: list.id })
  await shareProject(db, list.id, space.id)
  await syncDevice(ana)
  const { appLink } = await createInvite(remote, space, { inviterName: "Ana", listNames: [list.name] })
  return appLink
}

const serverUrl = parseServerUrl(process.argv[2] ?? "")
if (serverUrl === null) throw new Error(labels.onboarding.invalidServer)
console.log(await makeInvitation(serverUrl))
process.exit(0)
