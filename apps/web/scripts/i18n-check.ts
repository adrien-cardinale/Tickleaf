import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { isLanguage, type Language } from "@tickleaf/core"
import { checkTranslation, type Problem } from "../src/lib/i18n/check/check-translation"
import { readParameters } from "../src/lib/i18n/check/parameters"
import { en } from "../src/lib/i18n/en"
import { fr } from "../src/lib/i18n/fr"
import { TRANSLATIONS } from "../src/lib/i18n/translations"

// bun run i18n:check            every language
// bun run i18n:check de pl      these languages, warnings included
const asked = process.argv.slice(2)
const unknown = asked.filter((language) => !isLanguage(language))
if (unknown.length > 0) throw new Error(`Unknown language: ${unknown.join(", ")}`)

const frenchSource = readFileSync(fileURLToPath(new URL("../src/lib/i18n/fr.ts", import.meta.url)), "utf8")
const sources = { english: en, french: fr, parameters: readParameters(frenchSource, fr) }

async function dictionaryOf(language: Language): Promise<unknown> {
  if (language === "fr") return fr
  if (language === "en") return en
  const load = TRANSLATIONS[language]
  if (!load) throw new Error(`No texts for ${language}: write translations/${language}.ts, then bun run i18n:register`)
  return (await load()).translation
}

function countOf(problems: readonly Problem[], level: Problem["level"]): number {
  return problems.filter((problem) => problem.level === level).length
}

async function report(language: Language, withWarnings: boolean): Promise<boolean> {
  const problems = checkTranslation(language, await dictionaryOf(language), sources)
  for (const { path, level, message } of problems) {
    if (withWarnings || level !== "warning") console.log(`${language} ${level.padEnd(7)} ${path}: ${message}`)
  }
  const [missing, errors] = [countOf(problems, "missing"), countOf(problems, "error")]
  console.log(`${language}: ${missing} missing, ${errors} errors, ${countOf(problems, "warning")} warnings`)
  return missing + errors === 0
}

const languages = (asked.length > 0 ? asked : ["fr", "en", ...Object.keys(TRANSLATIONS)]) as Language[]
const results: boolean[] = []
for (const language of languages) results.push(await report(language, asked.length > 0))
if (results.includes(false)) process.exit(1)
