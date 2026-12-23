import type { Language } from "@tickleaf/core"
import { en } from "./en"
import { missingPaths } from "./merge"
import { TRANSLATIONS } from "./translations"

async function lacksTexts(language: Language): Promise<boolean> {
  const loaded = await TRANSLATIONS[language]?.()
  return missingPaths(en, loaded?.translation).length > 0
}

const languages = Object.keys(TRANSLATIONS) as Language[]
const lacking = await Promise.all(languages.map(lacksTexts))

/** Read by vite.config.ts: the translations that need the English texts to fill their gaps. */
export const incompleteLanguages: readonly Language[] = languages.filter((_, index) => lacking[index])
