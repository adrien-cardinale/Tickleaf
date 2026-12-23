import type { Language } from "@tickleaf/core"

/**
 * The plural forms each language needs (CLDR names, whole numbers). The "many" of Romance languages, for millions
 * only, is left out: it falls back to "other".
 */
export const PLURAL_FORMS = {
  fr: ["one", "other"],
  en: ["one", "other"],
  ar: ["zero", "one", "two", "few", "many", "other"],
  bg: ["one", "other"],
  ca: ["one", "other"],
  cs: ["one", "few", "other"],
  da: ["one", "other"],
  de: ["one", "other"],
  el: ["one", "other"],
  es: ["one", "other"],
  fa: ["one", "other"],
  fi: ["one", "other"],
  he: ["one", "two", "other"],
  hi: ["one", "other"],
  hr: ["one", "few", "other"],
  hu: ["one", "other"],
  id: ["other"],
  it: ["one", "other"],
  ja: ["other"],
  ko: ["other"],
  lt: ["one", "few", "other"],
  lv: ["zero", "one", "other"],
  ms: ["other"],
  nb: ["one", "other"],
  nl: ["one", "other"],
  pl: ["one", "few", "many"],
  "pt-BR": ["one", "other"],
  "pt-PT": ["one", "other"],
  ro: ["one", "few", "other"],
  ru: ["one", "few", "many"],
  sk: ["one", "few", "other"],
  sl: ["one", "two", "few", "other"],
  sv: ["one", "other"],
  th: ["other"],
  tr: ["one", "other"],
  uk: ["one", "few", "many"],
  ur: ["one", "other"],
  vi: ["other"],
  "zh-Hans": ["other"],
  "zh-Hant": ["other"],
} as const satisfies Record<Language, readonly Intl.LDMLPluralRule[]>

export type PluralForms<L extends Language> = Record<(typeof PLURAL_FORMS)[L][number], string>
