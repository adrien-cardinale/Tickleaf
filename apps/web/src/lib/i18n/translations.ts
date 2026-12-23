// Written by `bun run i18n:register` from the files of ./translations. Do not edit.
import type { Language } from "@tickleaf/core"
import type { Translation } from "./dictionary"

type Load = () => Promise<{ translation: Translation }>

export const TRANSLATIONS: Partial<Record<Language, Load>> = {
  ar: () => import("./translations/ar"),
  ca: () => import("./translations/ca"),
  da: () => import("./translations/da"),
  de: () => import("./translations/de"),
  el: () => import("./translations/el"),
  es: () => import("./translations/es"),
  fa: () => import("./translations/fa"),
  fi: () => import("./translations/fi"),
  he: () => import("./translations/he"),
  hi: () => import("./translations/hi"),
  hu: () => import("./translations/hu"),
  id: () => import("./translations/id"),
  it: () => import("./translations/it"),
  lt: () => import("./translations/lt"),
  lv: () => import("./translations/lv"),
  ms: () => import("./translations/ms"),
  nb: () => import("./translations/nb"),
  nl: () => import("./translations/nl"),
  "pt-BR": () => import("./translations/pt-BR"),
  "pt-PT": () => import("./translations/pt-PT"),
  ro: () => import("./translations/ro"),
  ru: () => import("./translations/ru"),
  sv: () => import("./translations/sv"),
  tr: () => import("./translations/tr"),
  uk: () => import("./translations/uk"),
  ur: () => import("./translations/ur"),
}
