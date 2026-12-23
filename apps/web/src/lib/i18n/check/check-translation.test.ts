import { describe, expect, test } from "bun:test"
import type { Language } from "@tickleaf/core"
import { textTools } from "../text-tools"
import { checkTranslation, type Problem } from "./check-translation"
import { readParameters } from "./parameters"

const FRENCH_SOURCE = `
  title: "Titre",
  count: (count: number) => plural(count),
  moved: (name: string, parent: string | null) =>
  nth: (index: number, day: string) =>
`

const french = {
  title: "Mes tâches du jour",
  count: (count: number) => `${count} ${count < 2 ? "tâche" : "tâches"}`,
  moved: (name: string, parent: string | null) => (parent === null ? `${name} sorti` : `${name} dans ${parent}`),
  nth: (index: number, day: string) => `${index === 1 ? "premier" : "dernier"} ${day}`,
  columns: ["Titre", "État"],
  nav: { today: "Aujourd’hui" },
  quickAdd: { hintTokens: ["demain"] },
}

const english = {
  title: "My tasks of the day",
  count: (count: number) => `${count} ${count === 1 ? "task" : "tasks"}`,
  moved: (name: string, parent: string | null) => (parent === null ? `${name} moved out` : `${name} to ${parent}`),
  nth: (index: number, day: string) => `${index === 1 ? "first" : "last"} ${day}`,
  columns: ["Title", "State"],
  nav: { today: "Today" },
  quickAdd: { hintTokens: ["tomorrow"] },
}

const { plural } = textTools("pl")

const polish = {
  title: "Moje zadania na dziś",
  count: (count: number) => plural(count, { one: "# zadanie", few: "# zadania", many: "# zadań" }),
  moved: (name: string, parent: string | null) => (parent === null ? `${name}: bez projektu` : `${name} w ${parent}`),
  nth: (index: number, day: string) => `${index === 1 ? "pierwszy" : "ostatni"} ${day}`,
  columns: ["Tytuł", "Stan"],
  nav: { today: "Dziś" },
  quickAdd: { hintTokens: ["tomorrow"] },
}

const sources = { english, french, parameters: readParameters(FRENCH_SOURCE, french) }

function problems(change: object, language: Language = "pl"): Problem[] {
  return checkTranslation(language, { ...polish, ...change }, sources)
}

const messages = (change: object) => problems(change).map(({ level, path, message }) => `${level} ${path} ${message}`)

describe("contrôle d’une langue", () => {
  test("accepte une langue juste", () => {
    expect(problems({})).toEqual([])
  })

  test("signale les textes absents, inconnus ou d’une autre nature", () => {
    expect(problems({ title: undefined }).map(({ level, path }) => [level, path])).toEqual([["missing", "title"]])
    expect(messages({ titel: "Tytuł" })[0]).toContain("error titel unknown text")
    expect(messages({ count: "zadania" })[0]).toContain("string instead of function")
    expect(problems({ columns: ["Tytuł"] })[0]?.level).toBe("missing")
    expect(messages({ columns: ["Tytuł", "Stan", "Inne"] })[0]).toContain("list of 3 instead of list of 2")
  })

  test("signale un paramètre oublié", () => {
    expect(messages({ moved: (name: string) => `${name} przeniesione` })[0]).toContain("lacks ‹#parent›")
    expect(messages({ count: () => plural(1, { one: "zadanie", few: "zadania", many: "zadań" }) })[0]).toContain(
      "must keep the numbers",
    )
  })

  test("signale les pluriels faux", () => {
    expect(messages({ count: (count: number) => `${count} zadań` })).toEqual([
      "error count changes with the number: build it with plural()",
    ])
    const withoutFew = { one: "# zadanie", many: "# zadań" } as never
    expect(messages({ count: (count: number) => plural(count, withoutFew) })).toEqual([
      "error count plural forms missing: few",
    ])
    const { plural: german } = textTools("de")
    expect(messages({ count: (count: number) => german(count, { one: "#", other: "#" }) })[0]).toContain(
      'uses the plurals of "de"',
    )
  })

  test("signale un nom mis dans une forme du pluriel, où son # serait remplacé", () => {
    const { plural: german } = textTools("de")
    const moved = (name: string) => german(2, { one: name, other: `${name} verschoben` })
    const found = checkTranslation("de", { moved }, sources).filter(({ path }) => path === "moved")
    expect(found[0]?.message).toContain("lacks ‹#name›")
  })

  test("signale un texte laissé en anglais", () => {
    expect(messages({ title: "My tasks of the day" })[0]).toContain("error title not translated")
    expect(messages({ nav: { today: "Today" } })[0]).toContain("warning nav.today same as English")
  })

  test("signale un texte trop long pour sa place", () => {
    expect(messages({ nav: { today: "Zadania na dzisiaj" } })[0]).toContain("18 letters wide, at most 14 fit")
  })

  test("signale les caractères interdits", () => {
    const wrong = [
      'Moje „zadania"',
      "Moje zadania...",
      "Moje  zadania",
      " Moje",
      "Moje — zadania",
      "Moje\u200f zadania",
    ]
    for (const title of [...wrong, "Moje {name}", "Moje <b>zadania</b>", "do\u0301m"]) {
      expect([title, problems({ title }).some(({ level }) => level === "error")]).toEqual([title, true])
    }
  })

  test("signale les espaces où un signe français passerait à la ligne", () => {
    const wrong = ["Partager « Courses »", "Est-ce la même ?", "Clé invalide : vérifiez-la", "Quitter?", "Titre: suite"]
    const right = ["Partager «\u00a0Courses\u00a0»\u00a0?", "https://tickleaf.example.ch", "à 14:30", "Lien\u00a0:"]
    const isRefused = (title: string) =>
      checkTranslation("fr", { title }, sources).some(({ level }) => level === "error")
    expect(wrong.map(isRefused)).toEqual(wrong.map(() => true))
    expect(right.filter(isRefused)).toEqual([])
  })

  test("signale un espace devant un signe dans les autres langues", () => {
    for (const title of ["To samo zadanie ?", "Zadanie : dom", "Lista « Dom »"]) {
      expect([title, problems({ title }).some(({ level }) => level === "error")]).toEqual([title, true])
    }
    expect(problems({ title: "Seznam »Dom« in »Delo«, naciśnij ? teraz" })).toEqual([])
  })

  test("signale un texte écrit dans un autre alphabet", () => {
    const title = checkTranslation("ru", { title: "Moi zadachi na den" }, sources).filter(
      ({ path }) => path === "title",
    )
    expect(title[0]?.message).toContain("not written in the script")
  })

  test("signale un exemple que l’ajout rapide ne comprend pas", () => {
    expect(messages({ quickAdd: { hintTokens: ["jutro"] } })[0]).toContain('quick add does not read "jutro"')
  })
})

describe("readParameters", () => {
  test("lit le type des paramètres dans l’ordre des fonctions", () => {
    expect(sources.parameters.get("moved")).toEqual([
      { name: "name", type: "string", nullable: false },
      { name: "parent", type: "string", nullable: true },
    ])
    expect(sources.parameters.get("nth")?.[0]?.type).toBe("rank")
  })

  test("refuse une source dont une fonction n’est pas lue", () => {
    expect(() => readParameters("", french)).toThrow("3 functions but 0")
  })
})
