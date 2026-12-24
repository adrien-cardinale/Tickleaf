type Store = Map<string, unknown>
type Write = (values: Store) => void

/** What the device keeps. A test may read it, and decide what becomes of the next writes. */
export type MemoryDisk = {
  databases: Map<string, Map<string, Store>>
  /** `full`: the writes are refused. `killed`: the app disappears before they are done. */
  failure: "full" | "killed" | null
}

export function createMemoryDisk(): MemoryDisk {
  return { databases: new Map(), failure: null }
}

function request<Result>(result: Result): IDBRequest<Result> {
  const pending = { result, error: null, onsuccess: null as (() => void) | null }
  queueMicrotask(() => pending.onsuccess?.())
  return pending as unknown as IDBRequest<Result>
}

function objectStore(values: Store, writes: Write[]) {
  const write = <Result>(change: Write, result: Result) => {
    writes.push(change)
    return request(result)
  }
  return {
    get: (key: string) => request(values.get(key)),
    getAllKeys: () => request([...values.keys()]),
    put: (value: unknown, key: string) => write((target) => target.set(key, value), key),
    delete: (key: string) => write((target) => target.delete(key), undefined),
  }
}

/** As in a browser, the writes of a transaction are done together or not at all. */
function openTransaction(values: Store, disk: MemoryDisk) {
  const writes: Write[] = []
  const transaction = {
    error: null as Error | null,
    oncomplete: null as (() => void) | null,
    onabort: null as (() => void) | null,
    objectStore: () => objectStore(values, writes),
  }
  setTimeout(() => {
    const failure = writes.length > 0 ? disk.failure : null
    if (failure === "killed") return
    if (failure === "full") {
      transaction.error = new DOMException("Plus de place", "QuotaExceededError")
      transaction.onabort?.()
      return
    }
    for (const write of writes) write(values)
    transaction.oncomplete?.()
  })
  return transaction
}

/** The part of IndexedDB the accounts use, kept in memory. */
export function createMemoryIdb(disk = createMemoryDisk()): Pick<IDBFactory, "open" | "deleteDatabase"> {
  const { databases } = disk

  function open(name: string): IDBOpenDBRequest {
    const isNew = !databases.has(name)
    const stores = databases.get(name) ?? new Map<string, Store>()
    databases.set(name, stores)
    const database = {
      createObjectStore: (store: string) => void stores.set(store, new Map()),
      transaction: (store: string) => openTransaction(stores.get(store) ?? new Map(), disk),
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
