import type { Attachment } from "@tickleaf/core"

export type NewFile = { name: string; contentType: string; bytes: Uint8Array }

/**
 * What the task screens need to handle files. Startup connects it to lib/files with provideTaskFiles;
 * until then the files of a task are listed, but they cannot be opened and none can be added.
 */
export type TaskFiles = {
  add: (taskId: string, file: NewFile) => Promise<unknown>
  /** null while the content has not reached this device. */
  read: (attachment: Attachment) => Promise<Uint8Array | null>
  remove: (attachment: Attachment) => Promise<unknown>
}

let provided: TaskFiles | null = null

export function provideTaskFiles(files: TaskFiles | null): void {
  provided = files
}

export function taskFiles(): TaskFiles | null {
  return provided
}
