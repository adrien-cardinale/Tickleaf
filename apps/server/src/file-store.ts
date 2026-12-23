import type { Database } from "bun:sqlite"

export const MAX_CHUNK_BYTES = 4 * 1024 * 1024
export const MAX_FILE_CHUNKS = 1024
// Les fichiers ne remplissent jamais tout : les tâches doivent pouvoir se synchroniser même quand il n'y a plus de place.
const FILES_QUOTA_SHARE = 0.9

export type StoredFile = { id: string; chunks: number; missing: number[] }
export type FileList = { files: StoredFile[]; next: string | null; usedBytes: number; maxBytes: number }
export type ChunkPosition = { fileId: string; index: number; total: number }
export type PutChunkResult = "ok" | "unknown-account" | "wrong-total" | "quota-exceeded" | "server-full"

export type FileStore = {
  list(userId: string, after: string, limit: number): FileList
  putChunk(userId: string, position: ChunkPosition, data: Uint8Array): PutChunkResult
  readChunk(userId: string, fileId: string, index: number): Uint8Array | null
  delete(userId: string, fileId: string): void
}

export type FileStoreOptions = { maxUserBytes: number; maxTotalBytes: number; occupiedBytes: () => number }

type FileRow = { id: string; chunks: number; received: string | null }

function filesShareOf(quota: number): number {
  return Math.floor(quota * FILES_QUOTA_SHARE)
}

function toStoredFile({ id, chunks, received }: FileRow): StoredFile {
  const indexes = new Set(received?.split(",").map(Number))
  return { id, chunks, missing: Array.from({ length: chunks }, (_, index) => index).filter((i) => !indexes.has(i)) }
}

export function createFileStore(
  db: Database,
  { maxUserBytes, maxTotalBytes, occupiedBytes }: FileStoreOptions,
): FileStore {
  const findUsed = db.query<{ used: number }, [string]>(
    "select used_bytes + file_bytes as used from users where id = ?",
  )
  const listFiles = db.query<FileRow, [string, string, number]>(
    `select id, chunks, (
       select group_concat(idx) from file_chunks where file_chunks.user_id = files.user_id and file_id = files.id
     ) as received
     from files where user_id = ? and id > ? order by id limit ?`,
  )
  const findFile = db.query<{ chunks: number }, [string, string]>(
    "select chunks from files where user_id = ? and id = ?",
  )
  const insertFile = db.query("insert into files (user_id, id, chunks, created_at) values (?, ?, ?, ?)")
  const chunkSize = db.query<{ size: number }, [string, string, number]>(
    "select length(data) as size from file_chunks where user_id = ? and file_id = ? and idx = ?",
  )
  const writeChunk = db.query("insert or replace into file_chunks (user_id, file_id, idx, data) values (?, ?, ?, ?)")
  const findChunk = db.query<{ data: Uint8Array }, [string, string, number]>(
    "select data from file_chunks where user_id = ? and file_id = ? and idx = ?",
  )
  const fileSize = db.query<{ size: number }, [string, string]>(
    "select coalesce(sum(length(data)), 0) as size from file_chunks where user_id = ? and file_id = ?",
  )
  const removeFile = db.query("delete from files where user_id = ? and id = ?")
  const addFileBytes = db.query("update users set file_bytes = file_bytes + ? where id = ?")

  function refuseSize(usedBytes: number, addedBytes: number): PutChunkResult | null {
    if (addedBytes <= 0) return null
    if (maxUserBytes > 0 && usedBytes + addedBytes > filesShareOf(maxUserBytes)) return "quota-exceeded"
    if (maxTotalBytes > 0 && occupiedBytes() + addedBytes > filesShareOf(maxTotalBytes)) return "server-full"
    return null
  }

  const putChunk = db.transaction(
    (userId: string, { fileId, index, total }: ChunkPosition, data: Uint8Array): PutChunkResult => {
      const user = findUsed.get(userId)
      if (!user) return "unknown-account"
      const file = findFile.get(userId, fileId)
      if (file && file.chunks !== total) return "wrong-total"
      const addedBytes = data.length - (chunkSize.get(userId, fileId, index)?.size ?? 0)
      const refusal = refuseSize(user.used, addedBytes)
      if (refusal) return refusal
      if (!file) insertFile.run(userId, fileId, total, new Date().toISOString())
      writeChunk.run(userId, fileId, index, data)
      addFileBytes.run(addedBytes, userId)
      return "ok"
    },
  )

  const deleteFile = db.transaction((userId: string, fileId: string): void => {
    const freed = fileSize.get(userId, fileId)?.size ?? 0
    removeFile.run(userId, fileId)
    addFileBytes.run(-freed, userId)
  })

  return {
    list(userId, after, limit) {
      const rows = listFiles.all(userId, after, limit + 1)
      const page = rows.slice(0, limit)
      return {
        files: page.map(toStoredFile),
        next: rows.length > limit ? (page.at(-1)?.id ?? null) : null,
        usedBytes: findUsed.get(userId)?.used ?? 0,
        maxBytes: filesShareOf(maxUserBytes),
      }
    },
    putChunk: (userId, position, data) => putChunk(userId, position, data),
    readChunk: (userId, fileId, index) => findChunk.get(userId, fileId, index)?.data ?? null,
    delete: (userId, fileId) => deleteFile(userId, fileId),
  }
}
