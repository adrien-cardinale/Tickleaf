import type { Drawer } from "../shared/world"

type Stores = Map<string, Map<IDBValidKey, unknown>>
type Handler = (() => void) | null

type Request = { result: unknown; error: null; onsuccess: Handler; onerror: Handler; onupgradeneeded: Handler }

function answer(result: unknown, prepare?: () => void): Request {
  const request: Request = { result, error: null, onsuccess: null, onerror: null, onupgradeneeded: null }
  queueMicrotask(() => {
    prepare?.()
    request.onsuccess?.()
  })
  return request
}

function openStore(values: Map<IDBValidKey, unknown>) {
  return {
    // A copy made by this frame: what an earlier load of the app has left belongs to a page that is gone.
    get: (key: IDBValidKey) => answer(structuredClone(values.get(key))),
    getAllKeys: () => answer([...values.keys()]),
    put: (value: unknown, key: IDBValidKey) => {
      values.set(key, structuredClone(value))
      return answer(key)
    },
    delete: (key: IDBValidKey) => {
      values.delete(key)
      return answer(undefined)
    },
  }
}

function connect(stores: Stores) {
  return {
    createObjectStore: (name: string) => void stores.set(name, new Map()),
    transaction: () => {
      const transaction = {
        error: null,
        oncomplete: null as Handler,
        onerror: null as Handler,
        onabort: null as Handler,
        objectStore: (name: string) => openStore(stores.get(name) ?? new Map()),
      }
      queueMicrotask(() => queueMicrotask(() => transaction.oncomplete?.()))
      return transaction
    },
    close: () => undefined,
  }
}

/**
 * The part of IndexedDB that Tickleaf uses, in the memory of the page: nothing stays in the visitor's browser,
 * and the two phones, which share an origin, each have their own.
 */
export function memoryDatabases(databases: Drawer["databases"]): IDBFactory {
  const factory = {
    open: (name: string) => {
      const known = databases.get(name)
      const stores: Stores = known ?? new Map()
      databases.set(name, stores)
      const request = answer(connect(stores), () => {
        if (!known) request.onupgradeneeded?.()
      })
      return request
    },
    deleteDatabase: (name: string) => {
      databases.delete(name)
      return answer(undefined)
    },
  }
  return factory as unknown as IDBFactory
}
