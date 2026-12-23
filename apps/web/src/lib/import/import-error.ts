import { labels } from "@/lib/labels"

export type ImportErrorKind = "network" | "unauthorized" | "forbidden" | "server" | "cancelled"

/** The import could not go on. What was already saved stays, and importing again picks up from there. */
export class ImportError extends Error {
  constructor(
    readonly kind: ImportErrorKind,
    options?: ErrorOptions,
  ) {
    super(labels.import.errors[kind], options)
  }
}

export function throwIfCancelled(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw new ImportError("cancelled")
}
