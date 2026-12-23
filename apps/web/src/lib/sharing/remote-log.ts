import type { Vault } from "@/lib/crypto/envelope"
import { PAYLOAD_VERSION } from "@/lib/sync/sync-schemas"
import {
  appendToLog,
  deleteLogThrough,
  deleteRemoteAccount,
  type FetchLike,
  fetchLogPage,
  type SyncConfig,
  SyncError,
} from "@/lib/sync/sync-transport"

const PAGE_SIZE = 200

export type SharingRemote = {
  fetch: FetchLike
  masterKey: Uint8Array
  signal?: AbortSignal
  now?: () => Date
  /** The personal account, which vouches for new logs when its own relay no longer takes signups. */
  personal?: { serverUrl: string; vault: Vault }
  /** Runs a full exchange with the log of one space. */
  syncSpace?: (spaceId: string) => Promise<unknown>
}

export class LogGoneError extends Error {
  constructor(
    /** An invitation whose time was over, rather than a log that someone deleted. */
    readonly isExpired = false,
  ) {
    super()
  }
}

/** `plain` is undefined when the entry can't be read. */
export type RemoteEntry = { seq: number; plain: unknown }

export type RemoteLog = {
  /** `urgent`: takes the room that the relay keeps for snapshots, for what must go through when a log is full. */
  append(content: Record<string, unknown>, urgent?: boolean): Promise<number>
  read(since?: number): Promise<RemoteEntry[]>
  /** Deletes the entries up to this one. The relay refuses to delete the last. */
  removeThrough(seq: number): Promise<void>
  remove(): Promise<void>
}

export function isFull(error: unknown): boolean {
  return error instanceof SyncError && error.kind === "quota"
}

export function nowOf(remote: SharingRemote): Date {
  return remote.now?.() ?? new Date()
}

async function openEntry(vault: Vault, data: string): Promise<unknown> {
  try {
    return JSON.parse(await vault.decryptText(data))
  } catch {
    return undefined
  }
}

export function remoteConfig(remote: SharingRemote, serverUrl: string, vault: Vault): SyncConfig {
  const sponsor = remote.personal?.serverUrl === serverUrl ? remote.personal.vault : undefined
  return {
    serverUrl,
    vault,
    fetch: remote.fetch,
    signal: remote.signal,
    sponsor,
    access: () => Promise.reject(new Error("Un journal distant n’a pas de base locale")),
  }
}

export async function orGone<Result>(request: Promise<Result>): Promise<Result> {
  try {
    return await request
  } catch (error) {
    throw error instanceof SyncError && error.kind === "deleted" ? new LogGoneError(error.reason === "expired") : error
  }
}

export function openRemoteLog(remote: SharingRemote, serverUrl: string, vault: Vault): RemoteLog {
  const config = remoteConfig(remote, serverUrl, vault)
  return {
    async append(content, urgent = false) {
      const plain = JSON.stringify({ v: PAYLOAD_VERSION, ...content })
      return (await orGone(appendToLog(config, plain, urgent))).seq
    },
    removeThrough: (seq) => orGone(deleteLogThrough(config, seq)),
    async read(since = 0) {
      const entries: RemoteEntry[] = []
      let cursor = since
      for (let hasMore = true; hasMore; ) {
        const page = await orGone(fetchLogPage(config, cursor, PAGE_SIZE))
        for (const { seq, data } of page.entries) entries.push({ seq, plain: await openEntry(vault, data) })
        hasMore = page.hasMore && page.cursor > cursor
        cursor = page.cursor
      }
      return entries
    },
    async remove() {
      try {
        await deleteRemoteAccount(config)
      } catch (error) {
        // The relay answers 401 for a log it never had.
        if (!(error instanceof SyncError && error.kind === "unauthorized")) throw error
      }
    },
  }
}
