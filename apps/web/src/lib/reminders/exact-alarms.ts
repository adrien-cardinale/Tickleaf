import { invoke } from "@tauri-apps/api/core"
import { useEffect, useSyncExternalStore } from "react"
import { isAndroid } from "@/lib/runtime"

/** `hasSwitch` is false before Android 12, where every app may ring at the exact time. */
export type ExactAlarmStatus = { allowed: boolean; hasSwitch: boolean }

type State = { status: ExactAlarmStatus | null; isOffered: boolean }

const OFFERED_KEY = "tickleaf.exact-alarms-offered"

let state: State = { status: null, isOffered: false }
const listeners = new Set<() => void>()

export function exactAlarmState(): State {
  return state
}

function change(next: Partial<State>): void {
  state = { ...state, ...next }
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function receive(status: ExactAlarmStatus): ExactAlarmStatus {
  if (status.allowed !== state.status?.allowed || status.hasSwitch !== state.status.hasSwitch) change({ status })
  return status
}

/** Null everywhere but on Android: the other systems ring at the exact time. */
export async function checkExactAlarms(): Promise<ExactAlarmStatus | null> {
  if (!isAndroid()) return null
  return receive(await invoke<ExactAlarmStatus>("plugin:geofence|check_exact_alarms"))
}

/** Explains the switch of Android once, when a first reminder needs it. */
export async function offerExactAlarms(): Promise<void> {
  const status = await checkExactAlarms()
  if (status === null || status.allowed || localStorage.getItem(OFFERED_KEY) !== null) return
  localStorage.setItem(OFFERED_KEY, "1")
  change({ isOffered: true })
}

export function closeExactAlarmOffer(): void {
  change({ isOffered: false })
}

/** Resolves when the person comes back from the page of Android. */
export async function openExactAlarmSettings(): Promise<void> {
  receive(await invoke<ExactAlarmStatus>("plugin:geofence|open_exact_alarm_settings"))
}

function refresh(): void {
  if (document.visibilityState === "hidden") return
  checkExactAlarms().catch((error: unknown) => console.error("État des alarmes exactes inconnu", error))
}

/** The switch as it is now: it can change in the settings of Android while the app is in the background. */
export function useExactAlarms(): ExactAlarmStatus | null {
  useEffect(() => {
    refresh()
    document.addEventListener("visibilitychange", refresh)
    return () => document.removeEventListener("visibilitychange", refresh)
  }, [])
  return useSyncExternalStore(subscribe, () => exactAlarmState().status)
}

export function useExactAlarmOffer(): boolean {
  return useSyncExternalStore(subscribe, () => exactAlarmState().isOffered)
}
