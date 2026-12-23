import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { setLocalDatabase } from "@/lib/local-db/current-database"
import { createMemoryDb, directAccess } from "@/lib/test-support/memory-db"
import { createMemoryIdb } from "@/lib/test-support/memory-idb"
import { restoreWindow, runOn } from "@/lib/test-support/tauri-window"
import { removeAccountFromDevice, switchAccount } from "./account-actions"
import type { DeviceAccount } from "./account-index"
import { addAndActivateAccount, readAccountIndex } from "./accounts"
import { setCurrentAccount } from "./current-account"

const CLEAR_PLACES = "plugin:geofence|clear_geofences"
const RELOAD = "reload"
const [FIRST, SECOND] = ["a".repeat(32), "b".repeat(32)] as const
const originalStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage")
const originalIdb = Object.getOwnPropertyDescriptor(globalThis, "indexedDB")
const steps: string[] = []

function define(name: string, value: unknown): void {
  Object.defineProperty(globalThis, name, { configurable: true, value })
}

function restore(name: string, original: PropertyDescriptor | undefined): void {
  if (original) Object.defineProperty(globalThis, name, original)
  else Reflect.deleteProperty(globalThis, name)
}

function runOnPhone(platform: string, answer: (command: string) => unknown = () => null): void {
  runOn(platform, (command) => {
    steps.push(command)
    if (command.endsWith("|get_pending")) return []
    return command.endsWith("|check_exact_alarms") ? { allowed: true, hasSwitch: true } : answer(command)
  })
  Object.assign(window, {
    Notification: { permission: "granted" },
    location: { reload: () => steps.push(RELOAD) },
  })
}

beforeEach(async () => {
  define("indexedDB", createMemoryIdb())
  define("localStorage", { getItem: () => null, setItem: () => {}, removeItem: () => {} })
  setLocalDatabase({
    isNew: false,
    run: directAccess(await createMemoryDb()),
    flush: async () => {},
    erase: async () => {},
  })
  for (const id of [SECOND, FIRST]) await addAndActivateAccount({ id, serverUrl: null, seedPending: false })
  setCurrentAccount((await readAccountIndex()).accounts.find(({ id }) => id === FIRST) as DeviceAccount)
  steps.length = 0
  runOnPhone("android")
})

afterEach(() => {
  restoreWindow()
  restore("localStorage", originalStorage)
  restore("indexedDB", originalIdb)
})

const placeSteps = () => steps.filter((step) => step === CLEAR_PLACES || step === RELOAD)

describe("alertes de lieu quand le compte ouvert change", () => {
  test("les efface en retirant le compte de l’appareil", async () => {
    await removeAccountFromDevice()
    expect(placeSteps()).toEqual([CLEAR_PLACES, RELOAD])
    expect((await readAccountIndex()).accounts.map(({ id }) => id)).toEqual([SECOND])
  })

  test("les efface en ouvrant un autre compte", async () => {
    await switchAccount(SECOND)
    expect(placeSteps()).toEqual([CLEAR_PLACES, RELOAD])
    expect((await readAccountIndex()).activeId).toBe(SECOND)
  })

  test("retire quand même le compte si Android refuse", async () => {
    runOnPhone("android", (command) => {
      if (command === CLEAR_PLACES) throw new Error("services Google absents")
      return null
    })
    await removeAccountFromDevice()
    expect(placeSteps()).toEqual([CLEAR_PLACES, RELOAD])
    expect((await readAccountIndex()).accounts).toHaveLength(1)
  })

  test("ne demande rien hors d’Android", async () => {
    runOnPhone("macos")
    await switchAccount(SECOND)
    expect(placeSteps()).toEqual([RELOAD])
  })
})
