import { describe, expect, test } from "bun:test"
import { LANGUAGES } from "@tickleaf/core"
import { isolateNames } from "./isolate"
import { missingPaths, withEnglish } from "./merge"
import { PLURAL_FORMS } from "./plural-forms"
import { textTools } from "./text-tools"

describe("textes d’une langue", () => {
  test("choisit la forme du pluriel et écrit le nombre", () => {
    const { plural } = textTools("pl")
    const tasks = (count: number) => plural(count, { one: "# zadanie", few: "# zadania", many: "# zadań" })
    expect([1, 3, 5, 12, 22, 25].map(tasks)).toEqual([
      "1 zadanie",
      "3 zadania",
      "5 zadań",
      "12 zadań",
      "22 zadania",
      "25 zadań",
    ])
    expect(textTools("de").plural(1234, { one: "#", other: "# Aufgaben" })).toBe("1.234 Aufgaben")
  })

  test("énumère comme la langue", () => {
    expect(textTools("de").list(["a", "b", "c"])).toBe("a, b und c")
  })

  test("la table des pluriels suit le CLDR", () => {
    for (const language of LANGUAGES) {
      const rules = new Intl.PluralRules(language)
      const used = new Set(Array.from({ length: 1000 }, (_, count) => rules.select(count)))
      expect([language, [...PLURAL_FORMS[language]].sort()]).toEqual([language, [...used].sort()])
    }
  })
})

describe("textes manquants", () => {
  const english = { a: { b: "B", c: (n: number) => `C${n}` }, list: ["x", "y"], d: "D" }

  test("sont listés et repris de l’anglais", () => {
    const translation = { a: { b: "b" }, list: ["1", "2"] }
    expect(missingPaths(english, translation)).toEqual(["a.c", "d"])
    expect(withEnglish(translation as never, english as never) as unknown).toEqual({
      a: { b: "b", c: english.a.c },
      list: ["1", "2"],
      d: "D",
    })
  })
})

describe("isolateNames", () => {
  test("isole les noms donnés à un texte, pas les nombres ni les absences", () => {
    const texts = isolateNames({
      moved: (name: string, parent: string | null) => `${name}>${parent}`,
      count: (n: number) => `${n}`,
      plain: "x",
    })
    expect(texts.moved("Bob!", null)).toBe("\u2068Bob!\u2069>null")
    expect(texts.count(3)).toBe("3")
    expect(texts.plain).toBe("x")
  })

  test("n’isole pas deux fois un texte fait d’autres textes", () => {
    const { onDay } = isolateNames({ onDay: (rule: string, day: string) => `${rule}, ${day}` })
    const nested = onDay(onDay("كل شهر", "الاثنين"), "")
    expect(nested).toBe("\u2068كل شهر\u2069, \u2068الاثنين\u2069, ")
  })
})
