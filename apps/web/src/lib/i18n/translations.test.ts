import { describe, expect, test } from "bun:test"
import { readdirSync, readFileSync } from "node:fs"
import type { Language } from "@tickleaf/core"
import { checkTranslation } from "./check/check-translation"
import { readParameters } from "./check/parameters"
import { en } from "./en"
import { fr } from "./fr"
import { TRANSLATIONS } from "./translations"

const source = readFileSync(`${import.meta.dir}/fr.ts`, "utf8")
const sources = { english: en, french: fr, parameters: readParameters(source, fr) }

async function translationOf(language: Language): Promise<unknown> {
  if (language === "fr") return fr
  return language === "en" ? en : (await TRANSLATIONS[language]?.())?.translation
}

describe("langues de l’interface", () => {
  test("chaque fichier de langue est enregistré", () => {
    const files = readdirSync(`${import.meta.dir}/translations`).map((file) => file.replace(/\.ts$/, ""))
    expect(files.sort()).toEqual(Object.keys(TRANSLATIONS).sort())
  })

  // The missing texts show in English: `bun run i18n:check` lists them, a new text does not wait for its translations.
  for (const language of ["fr", "en", ...Object.keys(TRANSLATIONS)] as Language[]) {
    test(`les textes présents sont justes : ${language}`, async () => {
      const problems = checkTranslation(language, await translationOf(language), sources)
      expect(problems.filter(({ level }) => level === "error")).toEqual([])
    })
  }
})
