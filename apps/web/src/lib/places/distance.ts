import type { Language } from "@tickleaf/core"
import { dictionaries } from "@/lib/i18n/dictionaries"
import { activeLanguage, LOCALE_TAGS } from "@/lib/i18n/locale"

const METERS_PER_KILOMETER = 1_000

function formatNumber(value: number, maximumFractionDigits: number, language: Language): string {
  return new Intl.NumberFormat(LOCALE_TAGS[language], { maximumFractionDigits }).format(value)
}

export function formatDistance(meters: number, language: Language = activeLanguage): string {
  const units = dictionaries[language].places
  const rounded = Math.round(meters)
  if (rounded < METERS_PER_KILOMETER) return units.meters(formatNumber(rounded, 0, language))
  return units.kilometers(formatNumber(meters / METERS_PER_KILOMETER, 1, language))
}
