import { describe, expect, test } from "bun:test"
import type { Recurrence } from "@tickleaf/core"
import { draftFromRule, previewDates, ruleFromDraft } from "./recurrence-draft"

const LAST_FRIDAY = "2026-10-30"

describe("formulaire de répétition", () => {
  test("propose d’abord le jour de l’échéance, chaque semaine", () => {
    const draft = draftFromRule(null, LAST_FRIDAY)
    expect(ruleFromDraft(draft, LAST_FRIDAY)).toEqual({ unit: "week", interval: 1, weekdays: [5] })
    expect(draft.nth).toEqual({ index: -1, weekdays: [5] })
    expect(draftFromRule(null, "2026-10-13").nth).toEqual({ index: 2, weekdays: [2] })
  })

  test("rend la règle telle quelle, avec ce que le formulaire ne montre pas", () => {
    const rules: Recurrence[] = [
      { unit: "week", interval: 2, weekdays: [1, 4], weekStart: 0, until: "2027-01-31" },
      { unit: "month", interval: 1, nth: { index: -1, weekdays: [1, 2, 3, 4, 5] }, remaining: 4 },
      { unit: "year", interval: 1 },
      { unit: "weekday", interval: 3 },
    ]
    for (const rule of rules) expect(ruleFromDraft(draftFromRule(rule, LAST_FRIDAY), LAST_FRIDAY)).toEqual(rule)
  })

  test("compte les semaines de la région dans une nouvelle règle seulement", () => {
    expect(ruleFromDraft(draftFromRule(null, LAST_FRIDAY, 0), LAST_FRIDAY)?.weekStart).toBe(0)
    const known: Recurrence = { unit: "week", interval: 2, weekdays: [1, 4] }
    expect(ruleFromDraft(draftFromRule(known, LAST_FRIDAY, 0), LAST_FRIDAY)).toEqual(known)
  })

  test("attend un formulaire complet", () => {
    const draft = draftFromRule(null, LAST_FRIDAY)
    for (const change of [
      { interval: "" },
      { interval: "0" },
      { interval: "1.5" },
      { interval: "1000" },
      { weekdays: [] },
      { end: "on", until: "" } as const,
      { end: "on", until: "2026-10-29" } as const,
      { end: "after", remaining: "0" } as const,
    ]) {
      expect(ruleFromDraft({ ...draft, ...change }, LAST_FRIDAY)).toBeNull()
    }
  })

  test("montre les prochaines dates jusqu’à la fin de la série", () => {
    const rule: Recurrence = { unit: "week", interval: 1, weekdays: [1, 4] }
    expect(previewDates("2026-11-02", rule, 3)).toEqual(["2026-11-02", "2026-11-05", "2026-11-09"])
    expect(previewDates("2026-11-02", { ...rule, remaining: 2 }, 3)).toEqual(["2026-11-02", "2026-11-05"])
    expect(previewDates("2026-11-02", { ...rule, until: "2026-11-03" }, 3)).toEqual(["2026-11-02"])
  })
})
