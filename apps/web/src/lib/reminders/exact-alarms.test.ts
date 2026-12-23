import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { restoreWindow, runOn } from "@/lib/test-support/tauri-window"
import { checkExactAlarms, closeExactAlarmOffer, exactAlarmState, offerExactAlarms } from "./exact-alarms"

const originalStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage")
const calls: string[] = []
let allowed = false

function runWithSwitch(platform: string | null): void {
  runOn(platform, (command) => {
    calls.push(command)
    return { allowed, hasSwitch: true }
  })
}

beforeEach(() => {
  const stored = new Map<string, string>()
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => stored.set(key, value),
    },
  })
  calls.length = 0
  allowed = false
  closeExactAlarmOffer()
})

afterEach(() => {
  restoreWindow()
  if (originalStorage) Object.defineProperty(globalThis, "localStorage", originalStorage)
  else Reflect.deleteProperty(globalThis, "localStorage")
})

describe("autorisation d’Android de sonner à l’heure exacte", () => {
  test("l’explique une seule fois", async () => {
    runWithSwitch("android")
    await offerExactAlarms()
    expect(exactAlarmState().isOffered).toBe(true)
    closeExactAlarmOffer()
    await offerExactAlarms()
    expect(exactAlarmState().isOffered).toBe(false)
  })

  test("ne demande rien quand elle est accordée, et pourra l’expliquer si elle est retirée", async () => {
    runWithSwitch("android")
    allowed = true
    await offerExactAlarms()
    expect(exactAlarmState()).toEqual({ status: { allowed: true, hasSwitch: true }, isOffered: false })
    allowed = false
    await offerExactAlarms()
    expect(exactAlarmState().isOffered).toBe(true)
  })

  test("ne concerne ni l’iPhone, ni l’ordinateur, ni le navigateur", async () => {
    for (const platform of ["ios", "macos", null]) {
      runWithSwitch(platform)
      expect(await checkExactAlarms()).toBeNull()
      await offerExactAlarms()
    }
    expect(exactAlarmState().isOffered).toBe(false)
    expect(calls).toEqual([])
  })
})
