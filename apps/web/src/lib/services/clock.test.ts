import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { nowIso, observeUpdate, seedUpdateClock, touched } from "./clock"

const FUTURE = "2100-01-01T00:00:00.000Z"

beforeEach(() => seedUpdateClock(null))
afterEach(() => seedUpdateClock(null))

describe("touched", () => {
  test("avance toujours, même dans la même milliseconde", () => {
    const timestamp = nowIso()
    const first = touched(timestamp).updatedAt
    const second = touched(timestamp).updatedAt
    expect(first > timestamp).toBe(true)
    expect(second > first).toBe(true)
  })

  test("dépasse la dernière version vue d'un autre appareil", () => {
    observeUpdate(FUTURE)
    expect(touched().updatedAt).toBe("2100-01-01T00:00:00.001Z")
  })

  test("dépasse la dernière version lue au démarrage", () => {
    seedUpdateClock(FUTURE)
    expect(touched().updatedAt).toBe("2100-01-01T00:00:00.001Z")
  })

  test("laisse les heures visibles à l'heure réelle", () => {
    observeUpdate(FUTURE)
    expect(Math.abs(Date.parse(nowIso()) - Date.now())).toBeLessThan(1000)
  })
})
