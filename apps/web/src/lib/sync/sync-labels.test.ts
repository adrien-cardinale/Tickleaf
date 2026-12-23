import { describe, expect, test } from "bun:test"
import { labels } from "@/lib/labels"
import { describeSyncState, describeSyncStatus } from "./sync-labels"
import type { SyncState } from "./sync-store"

const text = labels.sync.state

function state(change: Partial<SyncState>): SyncState {
  const lastAt = "2026-05-04T08:00:00Z"
  return {
    status: "idle",
    serverUrl: "https://relais.example",
    lastAt,
    lastError: null,
    pendingCount: 0,
    spaces: [],
    ...change,
  }
}

describe("état de la synchronisation", () => {
  test("ce qui vient d’être écrit n’inquiète pas, et le nombre reste dans le détail", () => {
    expect(describeSyncStatus(state({ pendingCount: 19 }))).toBe(text.syncing)
    expect(describeSyncState(state({ pendingCount: 19 }))).toStartWith(text.pending(19))
  })

  test("un vrai problème passe avant ce qui attend", () => {
    expect(describeSyncStatus(state({ status: "error", pendingCount: 19 }))).toBe(text.error)
    expect(describeSyncStatus(state({ status: "offline", pendingCount: 19 }))).toBe(text.offline)
    expect(describeSyncStatus(state({ status: "local", pendingCount: 19 }))).toBe(text.local)
  })

  test("dit que tout est à jour quand rien n’attend", () => {
    expect(describeSyncStatus(state({}))).toBe(text.upToDate)
  })
})
