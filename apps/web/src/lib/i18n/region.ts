import type { Language, Weekday } from "@tickleaf/core"
import { baseLanguage, defaultTag } from "./languages"

function regionOf(tag: string): string | undefined {
  try {
    return new Intl.Locale(tag).region
  } catch {
    return undefined
  }
}

function sharesRegions(language: Language): boolean {
  return !language.includes("-")
}

// English (US) is the factory setting of many devices: it says nothing about where the person lives.
function isFactorySetting(tag: string): boolean {
  return tag.toLowerCase() === "en-us"
}

/** The tag for dates, times and numbers: the chosen language with the region of the device. */
export function formatTag(language: Language, deviceTags: readonly string[]): string {
  const regional = deviceTags.filter((tag) => regionOf(tag) !== undefined)
  const [first] = regional
  const sameLanguage = regional.find((tag) => baseLanguage(tag) === baseLanguage(language))
  if (first !== undefined && first === sameLanguage) return first
  const abroad = regional.find((tag) => !isFactorySetting(tag))
  if (abroad !== undefined && abroad !== sameLanguage && sharesRegions(language)) {
    return `${language}-${regionOf(abroad)}`
  }
  return sameLanguage ?? defaultTag(language)
}

const SUNDAY_FIRST = new Set(
  "AG AS AU BD BR BS BT BW BZ CA CO DM DO ET GT GU HK HN ID IL IN JM JP KE KH KR LA MH MM MO MT MX MZ NI NP PA PE PH PK PR PT PY SA SG SV TH TT TW UM US VE VI WS YE ZA ZW".split(
    " ",
  ),
)
const SATURDAY_FIRST = new Set("AE AF BH DJ DZ EG IQ IR JO KW LY OM QA SD SY".split(" "))

type WeekAware = Intl.Locale & { getWeekInfo?: () => { firstDay: number }; weekInfo?: { firstDay: number } }

/** 0 is Sunday, like Date.getDay. */
export function firstDayOfWeek(tag: string): Weekday {
  const locale: WeekAware = new Intl.Locale(tag)
  const info = locale.getWeekInfo?.() ?? locale.weekInfo
  if (info) return (info.firstDay % 7) as Weekday
  const region = locale.maximize().region ?? ""
  if (SUNDAY_FIRST.has(region)) return 0
  return SATURDAY_FIRST.has(region) ? 6 : 1
}
