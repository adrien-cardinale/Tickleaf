import { toHex, type Vault } from "@/lib/crypto/envelope"
import { sha256 } from "@/lib/crypto/primitives"

/** Contents are stored under their SHA-256, so that every attachment row holding the same file shares one copy. */
export type FileStore = {
  put(id: string, bytes: Uint8Array): Promise<void>
  get(id: string): Promise<Uint8Array | null>
  delete(id: string): Promise<void>
  has(id: string): Promise<boolean>
  /** Erases every content but these. */
  retainOnly?(ids: readonly string[]): Promise<void>
}

export type RawFileStore = Omit<FileStore, "retainOnly"> & { list(): Promise<string[]> }

const encoder = new TextEncoder()

export function createRawMemoryStore(contents = new Map<string, Uint8Array>()): RawFileStore {
  return {
    put: async (id, bytes) => void contents.set(id, bytes.slice()),
    get: async (id) => contents.get(id)?.slice() ?? null,
    delete: async (id) => void contents.delete(id),
    has: async (id) => contents.has(id),
    list: async () => [...contents.keys()],
  }
}

async function openSealed(vault: Vault, sealed: Uint8Array): Promise<Uint8Array | null> {
  try {
    return await vault.decrypt(sealed)
  } catch {
    // An unreadable copy counts as absent, so that the file can be downloaded again.
    return null
  }
}

export function withFileEncryption(inner: RawFileStore, vault: Vault): FileStore {
  // The entry names must not reveal the hash of the contents either.
  const nameOf = async (id: string) => toHex(await sha256(encoder.encode(`${vault.credentials.secret}/${id}`)))
  return {
    put: async (id, bytes) => inner.put(await nameOf(id), await vault.encrypt(bytes)),
    get: async (id) => {
      const sealed = await inner.get(await nameOf(id))
      return sealed === null ? null : openSealed(vault, sealed)
    },
    delete: async (id) => inner.delete(await nameOf(id)),
    has: async (id) => inner.has(await nameOf(id)),
    retainOnly: async (ids) => {
      const kept = new Set(await Promise.all(ids.map(nameOf)))
      for (const name of await inner.list()) if (!kept.has(name)) await inner.delete(name)
    },
  }
}

export function createMemoryFileStore(): FileStore {
  const { list, ...raw } = createRawMemoryStore()
  return {
    ...raw,
    retainOnly: async (ids) => {
      const kept = new Set(ids)
      for (const id of await list()) if (!kept.has(id)) await raw.delete(id)
    },
  }
}
