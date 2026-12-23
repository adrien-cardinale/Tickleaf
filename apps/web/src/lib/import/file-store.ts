/** The same shape as FileStore of lib/files: anything that keeps bytes under an attachment id. */
export type FileStore = {
  put(id: string, bytes: Uint8Array): Promise<void>
  get(id: string): Promise<Uint8Array | null>
  delete(id: string): Promise<void>
  has(id: string): Promise<boolean>
}

export function createMemoryFileStore(): FileStore {
  const files = new Map<string, Uint8Array>()
  return {
    put: async (id, bytes) => void files.set(id, bytes.slice()),
    get: async (id) => files.get(id)?.slice() ?? null,
    delete: async (id) => void files.delete(id),
    has: async (id) => files.has(id),
  }
}
