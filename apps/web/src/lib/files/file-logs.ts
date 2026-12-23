import type { DbAccess } from "@/lib/sync/sync-transport"
import { FileError, isFileError } from "./file-error"
import type { FileStore } from "./file-store"
import { type FileRemote, listRemoteFiles, type RemoteFiles } from "./file-transport"

export type FileContext = {
  access: DbAccess
  files: FileStore
  /** The relay and vault of a space, or of the personal log for null. Null when no relay carries it. */
  remoteOf(spaceId: string | null): Promise<FileRemote | null>
}

export type FileLog = {
  spaceId: string | null
  remote: FileRemote | null
  /** Null when the relay did not answer, or stopped answering. */
  remoteFiles: RemoteFiles | null
  problem: FileError | null
}

export type FileLogs = { open(spaceId: string | null): Promise<FileLog> }

async function openLog(context: FileContext, spaceId: string | null, signal?: AbortSignal): Promise<FileLog> {
  const configured = await context.remoteOf(spaceId)
  if (!configured) return { spaceId, remote: null, remoteFiles: null, problem: null }
  const remote = signal ? { ...configured, signal } : configured
  try {
    return { spaceId, remote, remoteFiles: await listRemoteFiles(remote), problem: null }
  } catch (error) {
    if (!(error instanceof FileError) || isFileError(error, "interrupted")) throw error
    return { spaceId, remote, remoteFiles: null, problem: error }
  }
}

/** Asks each relay for its list of files once at most, when it is first needed. */
export function createFileLogs(context: FileContext, signal?: AbortSignal): FileLogs {
  const opened = new Map<string | null, Promise<FileLog>>()
  return {
    open(spaceId) {
      const log = opened.get(spaceId) ?? openLog(context, spaceId, signal)
      opened.set(spaceId, log)
      return log
    },
  }
}

export function holdsWhole({ remoteFiles }: FileLog, id: string): boolean {
  return remoteFiles?.missingChunks.get(id)?.length === 0
}
