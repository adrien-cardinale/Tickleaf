import { isLanguage, type Language } from "@tickleaf/core"
import { type ActiveLocale, setActiveLocale } from "./active"
import { deviceTags } from "./device-tags"
import { isRightToLeft, matchLanguage } from "./languages"
import { AVAILABLE_LANGUAGES, isAvailable, loadDictionary } from "./load-dictionary"
import { rememberLanguageOffline } from "./offline-language"
import { formatTag } from "./region"
import { storedLanguage } from "./stored-language"
import { setRegionalNumbers } from "./text-tools"

const LAST_RESORTS: readonly Language[] = ["en", "fr"]

function chooseLanguage(tags: readonly string[]): Language {
  const stored = storedLanguage()
  return isLanguage(stored) && isAvailable(stored) ? stored : matchLanguage(tags, AVAILABLE_LANGUAGES)
}

async function load(language: Language, tags: readonly string[]): Promise<ActiveLocale> {
  const tag = formatTag(language, tags)
  setRegionalNumbers(language, tag)
  const dictionary = await loadDictionary(language)
  return { language, tag, rightToLeft: isRightToLeft(language), dictionary }
}

async function loadFirst(languages: readonly Language[], tags: readonly string[]): Promise<ActiveLocale> {
  const [language, ...others] = languages
  if (language === undefined) throw new Error("No language could be loaded")
  return load(language, tags).catch((error: unknown) => {
    if (others.length === 0) throw error
    return loadFirst(others, tags)
  })
}

async function pseudoLocale(tags: readonly string[]): Promise<ActiveLocale | null> {
  if (!import.meta.env.DEV) return null
  const { isPseudoLocale, loadPseudoLocale } = await import("./pseudo")
  const stored = storedLanguage()
  return isPseudoLocale(stored) ? loadPseudoLocale(stored, formatTag("en", tags)) : null
}

function describePage({ language, rightToLeft }: ActiveLocale): void {
  document.documentElement.lang = language
  document.documentElement.dir = rightToLeft ? "rtl" : "ltr"
}

/** Must finish before any module that reads `labels` is imported. */
export async function startLanguage(): Promise<void> {
  const tags = await deviceTags()
  const chosen = chooseLanguage(tags)
  const locale = (await pseudoLocale(tags)) ?? (await loadFirst([chosen, ...LAST_RESORTS], tags))
  setActiveLocale(locale)
  describePage(locale)
  void rememberLanguageOffline(chosen).catch(() => undefined)
}
