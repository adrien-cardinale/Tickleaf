// Written by `bun run i18n:register` from the files of ./translations. Do not edit.
import type { Language } from "@tickleaf/core"
import type { Translation } from "./dictionary"

type Load = () => Promise<{ translation: Translation }>

export const TRANSLATIONS: Partial<Record<Language, Load>> = {
  ar: () => import("./translations/ar"),
  bg: () => import("./translations/bg"),
  cs: () => import("./translations/cs"),
  de: () => import("./translations/de"),
  hr: () => import("./translations/hr"),
  pl: () => import("./translations/pl"),
  sk: () => import("./translations/sk"),
  sl: () => import("./translations/sl"),
}
