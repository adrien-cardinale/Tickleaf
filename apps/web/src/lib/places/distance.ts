import type { Language } from "@tickleaf/core"
import { formatNumber } from "@/lib/format"
import { activeLanguage } from "@/lib/i18n/locale"
import { labels } from "@/lib/labels"

const METERS_PER_KILOMETER = 1_000

export function formatDistance(meters: number, language: Language = activeLanguage): string {
  const rounded = Math.round(meters)
  if (rounded < METERS_PER_KILOMETER) return labels.places.meters(formatNumber(rounded, {}, language))
  const kilometers = formatNumber(meters / METERS_PER_KILOMETER, { maximumFractionDigits: 1 }, language)
  return labels.places.kilometers(kilometers)
}
