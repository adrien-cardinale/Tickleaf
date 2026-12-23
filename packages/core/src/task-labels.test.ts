import { describe, expect, test } from "bun:test"
import { countLabels, hasLabel, matchKnownLabels, withLabel, withoutLabel } from "./task-labels"

describe("étiquettes", () => {
  test("ajoute une étiquette une seule fois, sans tenir compte de la casse", () => {
    expect(withLabel(["Maison"], "  Catégorie   rouge ")).toEqual(["Maison", "Catégorie rouge"])
    expect(withLabel(["Maison"], "maison")).toEqual(["Maison"])
    expect(withLabel([], "@sport")).toEqual(["sport"])
    expect(withLabel(["Maison"], " @ ")).toEqual(["Maison"])
  })

  test("retire une étiquette sans tenir compte de la casse", () => {
    expect(withoutLabel(["Maison", "Sport"], "MAISON")).toEqual(["Sport"])
    expect(hasLabel({ labels: ["Maison"] }, "maison")).toBe(true)
  })

  test("compte les tâches ouvertes de chaque étiquette, par ordre alphabétique", () => {
    const done = "2026-10-16T08:00:00.000Z"
    expect(
      countLabels([
        { labels: ["Sport", "Été"], completedAt: null },
        { labels: ["sport"], completedAt: done },
        { labels: ["Maison"], completedAt: done },
      ]),
    ).toEqual([
      { name: "Été", open: 1 },
      { name: "Maison", open: 0 },
      { name: "Sport", open: 1 },
    ])
  })

  test("reprend l’orthographe déjà utilisée", () => {
    expect(matchKnownLabels(["maison", "neuf"], ["Maison"])).toEqual(["Maison", "neuf"])
  })
})
