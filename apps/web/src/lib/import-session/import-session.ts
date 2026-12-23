import type { QueryClient } from "@tanstack/react-query"
import { useSyncExternalStore } from "react"
import { getCurrentAccount } from "@/lib/account/current-account"
import { getVault } from "@/lib/crypto/current-vault"
import { openFileStore } from "@/lib/files"
import {
  GRAPH_URL,
  ImportError,
  type ImportProgress,
  type ImportReport,
  importMicrosoftAccount,
  type ListProgress,
} from "@/lib/import"
import { type DeviceCode, type MicrosoftSession, SignInError, signInWithMicrosoft } from "@/lib/import/microsoft-auth"
import { labels } from "@/lib/labels"
import { invalidateData, runDb, settleLocalWrite } from "@/lib/queries"
import { runtimeFetch } from "@/lib/runtime"

/** Why an import stopped: `offline` goes on by itself, `signedOut` needs a new sign-in. */
export type StopReason = "offline" | "signedOut" | "failed"

export type ImportState =
  | { step: "idle"; error: string | null }
  | { step: "signing-in"; code: DeviceCode | null }
  | { step: "running"; progress: ImportProgress; lists: ListProgress[] }
  | { step: "stopped"; reason: StopReason; message: string; lists: ListProgress[] }
  | { step: "done"; report: ImportReport }

const RETRY_DELAY_MS = 30_000

const IDLE: ImportState = { step: "idle", error: null }

// Outside of React, so that the import goes on while one looks at the lists.
let state: ImportState = IDLE
let session: MicrosoftSession | null = null
let running: AbortController | null = null
const listeners = new Set<() => void>()

function setState(next: ImportState): void {
  state = next
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useImportSession(): ImportState {
  return useSyncExternalStore(subscribe, () => state)
}

export function isImporting(): boolean {
  return state.step === "running"
}

function knownLists(): ListProgress[] {
  return state.step === "running" || state.step === "stopped" ? state.lists : []
}

function stopReasonOf(error: unknown): StopReason {
  if (!(error instanceof ImportError)) return "failed"
  if (error.kind === "network") return "offline"
  return error.kind === "unauthorized" ? "signedOut" : "failed"
}

function showStop(error: unknown): void {
  const message = error instanceof Error ? error.message : labels.boot.unexpected
  const isCancelled = error instanceof ImportError && error.kind === "cancelled"
  setState(isCancelled ? IDLE : { step: "stopped", reason: stopReasonOf(error), message, lists: knownLists() })
}

// The browser does not always notice that the connection is back, so it is also tried from time to time.
function resumeWhenOnline(queryClient: QueryClient): void {
  const resume = () => {
    window.removeEventListener("online", resume)
    clearTimeout(timer)
    if (state.step === "stopped" && state.reason === "offline") void resumeImport(queryClient)
  }
  const timer = setTimeout(resume, RETRY_DELAY_MS)
  window.addEventListener("online", resume)
}

async function run(queryClient: QueryClient, { getAccessToken }: MicrosoftSession): Promise<void> {
  const controller = new AbortController()
  running = controller
  setState({ step: "running", progress: { phase: "lists", done: 0, total: null }, lists: knownLists() })
  try {
    const report = await importMicrosoftAccount({
      graphUrl: GRAPH_URL,
      fetch: runtimeFetch,
      getAccessToken,
      access: runDb,
      files: openFileStore(getCurrentAccount().id, getVault()),
      signal: controller.signal,
      onProgress: (progress) => {
        if (state.step !== "running") return
        // The tasks are there before the files: they can be shown already.
        if (progress.phase === "files" && state.progress.phase !== "files") void invalidateData(queryClient)
        setState({ ...state, progress })
      },
      onLists: (lists) => {
        if (state.step === "running") setState({ ...state, lists })
      },
    })
    setState({ step: "done", report })
  } catch (error) {
    showStop(error)
    if (stopReasonOf(error) === "offline") resumeWhenOnline(queryClient)
  } finally {
    running = null
    await settleLocalWrite(queryClient)
  }
}

/** Call it right in a click: the browser only lets a click open the window of Microsoft. */
export async function startImport(queryClient: QueryClient): Promise<void> {
  if (state.step === "running" || state.step === "signing-in") return
  const controller = new AbortController()
  running = controller
  const lists = knownLists()
  setState({ step: "signing-in", code: null })
  try {
    session = await signInWithMicrosoft({
      signal: controller.signal,
      onDeviceCode: (code) => {
        if (state.step === "signing-in") setState({ step: "signing-in", code })
      },
    })
  } catch (error) {
    const isCancelled = error instanceof SignInError && error.kind === "cancelled"
    const message = error instanceof Error ? error.message : labels.boot.unexpected
    return setState({ step: "idle", error: isCancelled ? null : message })
  }
  setState({ step: "running", progress: { phase: "lists", done: 0, total: null }, lists })
  await run(queryClient, session)
}

/** Goes on with the account already signed in. What is already copied is recognised, never doubled. */
export async function resumeImport(queryClient: QueryClient): Promise<void> {
  if (state.step === "running" || state.step === "signing-in") return
  if (session === null) return startImport(queryClient)
  await run(queryClient, session)
}

export function cancelImport(): void {
  running?.abort()
  if (state.step === "stopped") setState(IDLE)
}

export function resetImport(): void {
  if (state.step === "running") return
  session = null
  setState(IDLE)
}
