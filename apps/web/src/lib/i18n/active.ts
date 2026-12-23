import type { Language } from "@tickleaf/core"
import type { Dictionary } from "./dictionary"

export type ActiveLocale = {
  language: Language
  /** BCP 47 tag for dates, times and numbers. */
  tag: string
  rightToLeft: boolean
  dictionary: Dictionary
}

let active: ActiveLocale | null = null

export function setActiveLocale(locale: ActiveLocale): void {
  active = locale
}

/** The texts are loaded before the app is imported (see main.tsx), so that `labels` is a plain object everywhere. */
export function activeLocale(): ActiveLocale {
  if (active === null) throw new Error("Import this module after startLanguage()")
  return active
}
