import type { Language } from "@tickleaf/core"

const RIGHT_TO_LEFT: ReadonlySet<Language> = new Set(["ar", "fa", "he", "ur"])

export function isRightToLeft(language: Language): boolean {
  return RIGHT_TO_LEFT.has(language)
}

const DEFAULT_TAGS: Partial<Record<Language, string>> = { fr: "fr-CH", en: "en-US-u-hc-h23" }

/** The formats used when the device gives no region for this language. */
export function defaultTag(language: Language): string {
  return DEFAULT_TAGS[language] ?? language
}

const ALIASES: Record<string, string> = { iw: "he", in: "id", no: "nb", nn: "nb", mo: "ro" }
const TRADITIONAL_CHINESE = /^zh-(?:hant|tw|hk|mo)\b/i
const BRAZIL = /^pt(?:$|-br\b)/i

export function baseLanguage(tag: string): string {
  const [base = ""] = tag.toLowerCase().split(/[-_]/)
  return ALIASES[base] ?? base
}

function languageOf(tag: string): string {
  const base = baseLanguage(tag)
  if (base === "zh") return TRADITIONAL_CHINESE.test(tag) ? "zh-Hant" : "zh-Hans"
  if (base === "pt") return BRAZIL.test(tag) ? "pt-BR" : "pt-PT"
  return base
}

function closestTo(tag: string, available: readonly Language[]): Language | undefined {
  const wanted = languageOf(tag)
  return (
    available.find((language) => language === wanted) ??
    available.find((language) => wanted.startsWith("pt") && baseLanguage(language) === "pt")
  )
}

/** The first language of the device that we have, regional variants included. */
export function matchLanguage(tags: readonly string[], available: readonly Language[]): Language {
  for (const tag of tags) {
    const language = closestTo(tag.replaceAll("_", "-"), available)
    if (language !== undefined) return language
  }
  return "en"
}
