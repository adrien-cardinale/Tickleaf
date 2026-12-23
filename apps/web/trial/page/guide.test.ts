import { describe, expect, test } from "bun:test"
import type { SeenList, SeenTask, Snapshot } from "../shared/world"
import { MILESTONES, nextStep } from "./guide"
import { newStory, type Story } from "./story"

const shared: SeenList = { id: "groceries", name: "Courses", spaceId: "family" }
const task: SeenTask = {
  id: "milk",
  title: "Lait",
  isStep: false,
  isDone: false,
  listId: "groceries",
  spaceId: "family",
  changedAt: "2026-12-23T09:00:00Z",
  look: "",
}

function phone(change: Partial<Snapshot> = {}): Snapshot {
  return { isOpen: true, path: "/", lists: [], tasks: [], copies: [], people: 0, ...change }
}

function story(change: Partial<Story>): Story {
  return { ...newStory(), started: { lea: true, marc: true }, ...change }
}

const together = { lists: [shared], tasks: [task] }

describe("guide de l’essai", () => {
  test("commence par l’import de Léa, avec le nom du vrai bouton", () => {
    const step = nextStep(story({}))
    expect(step).toMatchObject({ done: 0, phone: "lea" })
    expect(step.text).toContain("Je viens de Microsoft To Do")
  })

  test("demande d’envoyer le lien, puis de l’ouvrir chez Marc", () => {
    const phones = { lea: phone({ lists: [shared] }), marc: phone() }
    expect(nextStep(story({ phones }))).toMatchObject({ done: 1, phone: "lea" })
    expect(nextStep(story({ phones, isSent: true }))).toMatchObject({ done: 2, phone: "marc" })
  })

  test("demande de réunir les copies tant qu’il en reste une", () => {
    const phones = { lea: phone(together), marc: phone({ ...together, copies: ["Courses"] }) }
    expect(nextStep(story({ phones, isSent: true }))).toMatchObject({ done: 3, phone: "marc" })
  })

  test("mène les deux téléphones à la même liste avant de la modifier", () => {
    const open = phone({ ...together, path: "/project/groceries" })
    const steps = [
      { lea: phone(together), marc: phone(together) },
      { lea: phone(together), marc: open },
      { lea: open, marc: open },
    ].map((phones) => nextStep(story({ phones, isSent: true })).phone)
    expect(steps).toEqual(["marc", "lea", null])
  })

  test("n’annonce le nombre de tâches que si les deux téléphones sont d’accord", () => {
    const before = { lea: 1, marc: 1 }
    const phones = { lea: phone(together), marc: phone(together) }
    expect(nextStep(story({ phones, before })).note).toContain("Ensemble, 1")
    const late = { ...phones, lea: phone({ lists: [shared] }) }
    expect(nextStep(story({ phones: late, before })).note).toBeUndefined()
  })

  test("se termine quand un changement est arrivé", () => {
    const phones = { lea: phone(together), marc: phone(together) }
    const latest = { from: "marc", to: "lea", title: "Lait", delayMs: 612 } as const
    const step = nextStep(story({ phones, latest }))
    expect(step.done).toBe(MILESTONES.length)
    expect(step.text).toContain("0,6 s")
  })
})
