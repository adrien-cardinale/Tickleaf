import { isLanguage, type Language } from "@tickleaf/core"

const LANGUAGE_KEY = "tickleaf.language"
const FALLBACK_LANGUAGE: Language = "fr"

export const LANGUAGE_NAMES: Record<Language, string> = {
  fr: "Français",
  en: "English",
}

export const LOCALE_TAGS: Record<Language, string> = {
  fr: "fr-CH",
  en: "en-GB",
}

function storedLanguage(): Language | null {
  try {
    const stored = globalThis.localStorage?.getItem(LANGUAGE_KEY)
    return isLanguage(stored) ? stored : null
  } catch {
    return null
  }
}

function systemLanguage(): Language {
  const tag = globalThis.navigator?.language
  if (typeof tag !== "string") return FALLBACK_LANGUAGE
  return tag.toLowerCase().startsWith("fr") ? "fr" : "en"
}

export const activeLanguage: Language = storedLanguage() ?? systemLanguage()

export function saveLanguage(language: Language): void {
  localStorage.setItem(LANGUAGE_KEY, language)
}
