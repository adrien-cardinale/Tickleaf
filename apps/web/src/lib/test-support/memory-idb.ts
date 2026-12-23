type Stores = Map<string, Map<string, Map<string, unknown>>>

function request<Result>(result: Result): IDBRequest<Result> {
  const pending = { result, error: null, onsuccess: null as (() => void) | null }
  queueMicrotask(() => pending.onsuccess?.())
  return pending as unknown as IDBRequest<Result>
}

function objectStore(values: Map<string, unknown>) {
  return {
    get: (key: string) => request(values.get(key)),
    put: (value: unknown, key: string) => request(values.set(key, value) && key),
    delete: (key: string) => request(void values.delete(key)),
  }
}

/** The part of IndexedDB the accounts use, kept in memory. */
export function createMemoryIdb(): Pick<IDBFactory, "open" | "deleteDatabase"> {
  const databases: Stores = new Map()

  function open(name: string): IDBOpenDBRequest {
    const isNew = !databases.has(name)
    const stores = databases.get(name) ?? new Map<string, Map<string, unknown>>()
    databases.set(name, stores)
    const database = {
      createObjectStore: (store: string) => void stores.set(store, new Map()),
      transaction: (store: string) => {
        const transaction = {
          oncomplete: null as (() => void) | null,
          objectStore: () => objectStore(stores.get(store) ?? new Map()),
        }
        setTimeout(() => transaction.oncomplete?.())
        return transaction
      },
      close: () => {},
    }
    const opening = {
      result: database,
      onupgradeneeded: null as (() => void) | null,
      onsuccess: null as (() => void) | null,
    }
    queueMicrotask(() => {
      if (isNew) opening.onupgradeneeded?.()
      opening.onsuccess?.()
    })
    return opening as unknown as IDBOpenDBRequest
  }

  return {
    open,
    deleteDatabase: (name) => {
      databases.delete(name)
      return request(undefined) as unknown as IDBOpenDBRequest
    },
  }
}
