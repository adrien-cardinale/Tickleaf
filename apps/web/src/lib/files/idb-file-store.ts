import type { Vault } from "@/lib/crypto/envelope"
import { labels } from "@/lib/labels"
import { FileError } from "./file-error"
import { type FileStore, type RawFileStore, withFileEncryption } from "./file-store"

const STORE_NAME = "files"

function databaseName(accountId: string): string {
  return `tickleaf-files:${accountId}`
}

export function storageError(cause: DOMException | null): Error {
  if (cause?.name === "QuotaExceededError") return new FileError("storage-full")
  return cause ?? new Error(labels.errors.storageWriteFailed)
}

function open(name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE_NAME)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(storageError(request.error))
  })
}

async function run<Result>(
  name: string,
  mode: IDBTransactionMode,
  task: (store: IDBObjectStore) => IDBRequest<Result>,
): Promise<Result> {
  const database = await open(name)
  try {
    return await new Promise<Result>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, mode)
      const request = task(transaction.objectStore(STORE_NAME))
      transaction.oncomplete = () => resolve(request.result)
      transaction.onerror = () => reject(storageError(transaction.error ?? request.error))
      transaction.onabort = () => reject(storageError(transaction.error ?? request.error))
    })
  } finally {
    database.close()
  }
}

// A database of its own: the one of the tasks is rewritten whole on each save and must not carry the files along.
function createIdbStore(name: string): RawFileStore {
  return {
    put: async (id, bytes) => void (await run(name, "readwrite", (store) => store.put(bytes, id))),
    get: async (id) => {
      const value = await run<unknown>(name, "readonly", (store) => store.get(id))
      return value instanceof Uint8Array ? value : null
    },
    delete: async (id) => void (await run(name, "readwrite", (store) => store.delete(id))),
    has: async (id) => (await run(name, "readonly", (store) => store.count(id))) > 0,
    list: async () => (await run(name, "readonly", (store) => store.getAllKeys())).map(String),
  }
}

export function openFileStore(accountId: string, vault: Vault): FileStore {
  return withFileEncryption(createIdbStore(databaseName(accountId)), vault)
}

export function eraseFileStore(accountId: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(databaseName(accountId))
    request.onsuccess = () => resolve()
    request.onerror = () => reject(storageError(request.error))
  })
}
