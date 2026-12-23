import type { Language, Weekday } from "@tickleaf/core"
import { activeLocale } from "./active"
import { firstDayOfWeek } from "./region"

export const activeLanguage: Language = activeLocale().language

/** BCP 47 tag for dates, times and numbers: the language of the interface with the region of the device. */
export const activeTag: string = activeLocale().tag

export const isInterfaceRightToLeft: boolean = activeLocale().rightToLeft

/** The physical side that comes after the text, for the components that only know left and right. */
export const sideAfter = isInterfaceRightToLeft ? "left" : "right"

/** The first day of the week in the region: 0 is Sunday. */
export function weekStartsOn(): Weekday {
  return firstDayOfWeek(activeTag)
}
