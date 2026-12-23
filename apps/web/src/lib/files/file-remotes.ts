import { type Db, spaces } from "@tickleaf/db"
import { eq } from "@tickleaf/db/orm"
import { getVault } from "@/lib/crypto/current-vault"
import { deriveVault, fromBase64, type Vault } from "@/lib/crypto/envelope"
import { runtimeFetch } from "@/lib/runtime"
import { resolveServerUrl } from "@/lib/sync/server-url"
import type { DbAccess } from "@/lib/sync/sync-transport"
import type { FileContext } from "./file-logs"
import type { FileRemote } from "./file-transport"

type SpaceAccess = { key: string; serverUrl: string }

async function readSpace(db: Db, id: string): Promise<SpaceAccess | null> {
  const [space] = await db
    .select({ key: spaces.key, serverUrl: spaces.serverUrl })
    .from(spaces)
    .where(eq(spaces.id, id))
  return space ?? null
}

export function createRemoteOf(access: DbAccess): FileContext["remoteOf"] {
  const vaults = new Map<string, Promise<Vault>>()

  function vaultOf(key: string): Promise<Vault> {
    const vault = vaults.get(key) ?? deriveVault(fromBase64(key))
    vaults.set(key, vault)
    return vault
  }

  async function spaceRemote(spaceId: string): Promise<FileRemote | null> {
    const space = await access((db) => readSpace(db, spaceId))
    return space && { serverUrl: space.serverUrl, vault: await vaultOf(space.key), fetch: runtimeFetch }
  }

  return async (spaceId) => {
    if (spaceId !== null) return spaceRemote(spaceId)
    const serverUrl = resolveServerUrl()
    return serverUrl === null ? null : { serverUrl, vault: getVault(), fetch: runtimeFetch }
  }
}
