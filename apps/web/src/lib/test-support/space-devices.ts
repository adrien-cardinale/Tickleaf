import type { Db } from "@tickleaf/db"
import { deriveVault, type Vault } from "../crypto/envelope"
import { generateMasterKey } from "../crypto/master-key"
import { openRemoteLog, type SharingRemote } from "../sharing/remote-log"
import { maintainSpaces, settleSpaces } from "../sharing/settle"
import { spaceVault } from "../sharing/spaces"
import { createSyncEngine, type SyncEngine, type SyncEngineOptions } from "../sync/sync-engine"
import type { DbAccess, FetchLike } from "../sync/sync-transport"
import { createMemoryDb, serialAccess } from "./memory-db"

// A device as the app assembles it: a database, the synchronization engine and the upkeep of its spaces.

export const SERVER_URL = "https://tickleaf.test"

// The tests decide when a device synchronizes.
const NEVER_MS = 2 ** 31 - 1

export type Device = {
  db: Db
  access: DbAccess
  masterKey: Uint8Array
  vault: Vault
  remote: SharingRemote
  engine: SyncEngine
  hasRelay: boolean
  /** Replaced by a test to act on what the device sends. */
  fetch: FetchLike
}

export async function openDevice(
  fetch: FetchLike,
  masterKey = generateMasterKey(),
  hasRelay = true,
  options: Partial<SyncEngineOptions> = {},
): Promise<Device> {
  const db = await createMemoryDb()
  const access = serialAccess(db)
  const vault = await deriveVault(masterKey)
  const engine = createSyncEngine({
    access,
    fetch: (url, init) => device.fetch(url, init),
    personal: () => (hasRelay ? { serverUrl: SERVER_URL, vault } : null),
    upkeep: {
      settle: () => access((tx) => settleSpaces(tx, masterKey)),
      maintain: (remote) => maintainSpaces(access, { ...remote, masterKey }),
    },
    onData: () => undefined,
    onAttachments: () => undefined,
    onStatus: () => undefined,
    pushDelays: { personalMs: NEVER_MS, sharedMs: NEVER_MS },
    ...options,
  })
  const device: Device = {
    db,
    access,
    masterKey,
    vault,
    engine,
    hasRelay,
    fetch,
    remote: { ...engine.remote(), masterKey },
  }
  return device
}

/** One run on the log of a space alone. `beforePush` happens once the changes of the others were read. */
export async function syncSpace(device: Device, spaceId: string, beforePush?: () => Promise<unknown>): Promise<void> {
  const { fetch } = device
  let isPushing = false
  device.fetch = async (url, init) => {
    if (init.method === "POST" && !isPushing) {
      isPushing = true
      await beforePush?.()
    }
    return fetch(url, init)
  }
  try {
    await device.remote.syncSpace?.(spaceId)
  } finally {
    device.fetch = fetch
  }
}

export async function syncDevice({ engine, hasRelay }: Device): Promise<void> {
  await engine.syncAll()
  // The upkeep of the spaces may have changed the personal log, which the app sends a few seconds later.
  if (hasRelay) await engine.syncLog(null)
}

/** Everything the holder of a space key can read on the relay, whether or not the app would show it. */
export async function readableIn(device: Device, space: { key: string; serverUrl: string }): Promise<string> {
  const log = openRemoteLog(device.remote, space.serverUrl, await spaceVault(space))
  return JSON.stringify(await log.read())
}
