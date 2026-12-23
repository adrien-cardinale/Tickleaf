import type { Language } from "@tickleaf/core"
import type { Dictionary, Translation } from "./dictionary"
import { isolateNames } from "./isolate"
import { isRightToLeft } from "./languages"
import { withEnglish } from "./merge"
import { TRANSLATIONS } from "./translations"

const SOURCES: Partial<Record<Language, () => Promise<Dictionary>>> = {
  fr: () => import("./fr").then((module) => module.fr),
  en: () => import("./en").then((module) => module.en),
}

export const AVAILABLE_LANGUAGES: readonly Language[] = ["fr", "en", ...(Object.keys(TRANSLATIONS) as Language[])]

export function isAvailable(language: Language): boolean {
  return AVAILABLE_LANGUAGES.includes(language)
}

// English is downloaded too only for a language that lacks texts; the build knows which ones (see vite.config.ts).
function needsEnglish(language: Language): boolean {
  if (import.meta.env?.DEV !== false || typeof __INCOMPLETE_LANGUAGES__ === "undefined") return true
  return __INCOMPLETE_LANGUAGES__.includes(language)
}

async function completed(language: Language, load: () => Promise<{ translation: Translation }>): Promise<Dictionary> {
  if (!needsEnglish(language)) return (await load()).translation as Dictionary
  const [{ translation }, { en }] = await Promise.all([load(), import("./en")])
  return withEnglish(translation, en)
}

export async function loadDictionary(language: Language): Promise<Dictionary> {
  const source = SOURCES[language]
  if (source) return source()
  const load = TRANSLATIONS[language]
  if (!load) throw new Error(`No texts for ${language}`)
  const dictionary = await completed(language, load)
  return isRightToLeft(language) ? isolateNames(dictionary) : dictionary
}
