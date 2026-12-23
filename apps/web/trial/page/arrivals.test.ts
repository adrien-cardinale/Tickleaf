import { describe, expect, test } from "bun:test"
import type { SeenTask, Snapshot } from "../shared/world"
import { createArrivals } from "./arrivals"

const SINCE = Date.parse("2026-12-23T10:00:00Z")
const milk: SeenTask = {
  id: "milk",
  title: "Lait",
  isStep: false,
  isDone: false,
  listId: "groceries",
  spaceId: "family",
  changedAt: "2026-12-23T09:00:00Z",
  look: "à acheter",
}
const bought: SeenTask = { ...milk, isDone: true, changedAt: "2026-12-23T10:00:05.000Z", look: "acheté" }

function holding(...tasks: SeenTask[]): Snapshot {
  return { isOpen: true, path: "/", lists: [], tasks, copies: [], people: 2 }
}

describe("changements qui arrivent sur l’autre téléphone", () => {
  test("mesure le temps entre l’écriture et l’arrivée", () => {
    const arrivals = createArrivals(SINCE, () => Date.parse("2026-12-23T10:00:05.600Z"))
    arrivals.see("lea", holding(milk))
    arrivals.see("marc", holding(milk))
    expect(arrivals.see("marc", holding(bought))).toBeNull()
    expect(arrivals.see("lea", holding(bought))).toEqual({ from: "marc", to: "lea", title: "Lait", delayMs: 600 })
  })

  test("ignore la réunion des copies, qui a eu lieu avant", () => {
    const arrivals = createArrivals(SINCE)
    arrivals.see("marc", holding(milk))
    expect(arrivals.see("lea", holding(milk))).toBeNull()
  })

  test("compte un changement fait avant que la réunion ait fini de voyager", () => {
    const arrivals = createArrivals(SINCE)
    arrivals.see("lea", holding())
    arrivals.see("marc", holding(bought))
    expect(arrivals.see("lea", holding(bought))).toMatchObject({ from: "marc", to: "lea" })
  })

  test("ne compte qu’une fois le même changement", () => {
    const arrivals = createArrivals(SINCE)
    arrivals.see("lea", holding(bought))
    arrivals.see("marc", holding(bought))
    expect(arrivals.see("marc", holding(bought))).toBeNull()
    expect(arrivals.see("lea", holding(bought))).toBeNull()
  })

  test("ne regarde pas les listes personnelles", () => {
    const arrivals = createArrivals(SINCE)
    arrivals.see("lea", holding({ ...bought, spaceId: null }))
    expect(arrivals.see("marc", holding({ ...bought, spaceId: null }))).toBeNull()
  })
})
