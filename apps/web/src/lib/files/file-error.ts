import { labels } from "@/lib/labels"

export const MAX_FILE_BYTES = 100 * 1024 * 1024
const BYTES_PER_MEGABYTE = 1024 * 1024

const { errors: syncErrors } = labels.sync
const { errors: fileErrors } = labels.files

const MESSAGES = {
  network: syncErrors.network,
  unauthorized: syncErrors.unauthorized,
  deleted: syncErrors.accountDeleted,
  busy: syncErrors.tooManyRequests,
  server: syncErrors.invalidResponse,
  unsupported: fileErrors.unsupported,
  quota: fileErrors.quota,
  waiting: fileErrors.waiting,
  missing: fileErrors.missing,
  corrupt: fileErrors.corrupt,
  "storage-full": fileErrors.storageFull,
  "too-large": fileErrors.tooLarge(MAX_FILE_BYTES / BYTES_PER_MEGABYTE),
  interrupted: fileErrors.interrupted,
} as const

export type FileErrorKind = keyof typeof MESSAGES

export class FileError extends Error {
  constructor(
    readonly kind: FileErrorKind,
    message: string = MESSAGES[kind],
  ) {
    super(message)
  }
}

export function isFileError(error: unknown, kind: FileErrorKind): boolean {
  return error instanceof FileError && error.kind === kind
}
