import type { Space } from "@tickleaf/core"
import { labels } from "@/lib/labels"
import { OLDEST_READER_VERSION } from "@/lib/sync/sync-schemas"
import { type DbAccess, SyncError } from "@/lib/sync/sync-transport"
import { openRemoteLog, type SharingRemote } from "./remote-log"
import { draftSpace, insertSpace, type NewSpace, spaceVault } from "./spaces"

/** A relay that closed its signups opens a log for the account it knows, unless it is too old to hear about it. */
async function vouchedInVain({ personal, ...remote }: SharingRemote, serverUrl: string): Promise<boolean> {
  if (personal?.serverUrl !== serverUrl) return false
  return (await openRemoteLog(remote, serverUrl, personal.vault).read()).length > 0
}

async function openLog(remote: SharingRemote, space: Space): Promise<void> {
  const log = openRemoteLog(remote, space.serverUrl, await spaceVault(space))
  try {
    await log.append({ compatibleFrom: OLDEST_READER_VERSION })
  } catch (error) {
    const isRefused = error instanceof SyncError && error.kind === "closed"
    if (isRefused && (await vouchedInVain(remote, space.serverUrl))) throw new Error(labels.sharing.errors.oldServer)
    throw error
  }
}

/** A new space, once its relay has taken its log: a list moved there earlier would vanish from my other devices. */
export async function openSpace(access: DbAccess, remote: SharingRemote, options: Omit<NewSpace, "masterKey">) {
  const draft = await draftSpace({ ...options, masterKey: remote.masterKey })
  await openLog(remote, draft.space)
  return access((db) => insertSpace(db, draft))
}
