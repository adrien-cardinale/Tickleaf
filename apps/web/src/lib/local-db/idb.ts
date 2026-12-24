import { labels } from "@/lib/labels"

const DATABASE_NAME = "tickleaf"
const STORE_NAME = "kv"

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE_NAME)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error(labels.boot.noIndexedDb))
  })
}

async function run<Result>(mode: IDBTransactionMode, task: (store: IDBObjectStore) => () => Result): Promise<Result> {
  const database = await open()
  try {
    return await new Promise<Result>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, mode)
      const readResult = task(transaction.objectStore(STORE_NAME))
      transaction.oncomplete = () => resolve(readResult())
      transaction.onerror = () => reject(transaction.error ?? new Error(labels.errors.storageWriteFailed))
      transaction.onabort = () => reject(transaction.error ?? new Error(labels.errors.storageAborted))
    })
  } finally {
    database.close()
  }
}

export async function idbGet(key: string): Promise<Uint8Array | null> {
  const value = await run<unknown>("readonly", (store) => {
    const request = store.get(key)
    return () => request.result
  })
  return value instanceof Uint8Array ? value : null
}

export function idbKeys(): Promise<string[]> {
  return run("readonly", (store) => {
    const request = store.getAllKeys()
    return () => request.result.map(String)
  })
}

/** Writes all of it or nothing, whatever happens meanwhile. A null value deletes the entry. */
export function idbWrite(changes: ReadonlyMap<string, Uint8Array | null>): Promise<void> {
  return run("readwrite", (store) => {
    for (const [key, value] of changes) {
      if (value === null) store.delete(key)
      else store.put(value, key)
    }
    return () => undefined
  })
}

export function idbSet(key: string, value: Uint8Array): Promise<void> {
  return idbWrite(new Map([[key, value]]))
}

export function idbDelete(key: string): Promise<void> {
  return idbWrite(new Map([[key, null]]))
}
