// Written by `bun run i18n:register` from the files of ./translations. Do not edit.
import type { Language } from "@tickleaf/core"
import type { Translation } from "./dictionary"

type Load = () => Promise<{ translation: Translation }>

export const TRANSLATIONS: Partial<Record<Language, Load>> = {
  ar: () => import("./translations/ar"),
  ca: () => import("./translations/ca"),
  de: () => import("./translations/de"),
  es: () => import("./translations/es"),
  it: () => import("./translations/it"),
  "pt-BR": () => import("./translations/pt-BR"),
  "pt-PT": () => import("./translations/pt-PT"),
  ro: () => import("./translations/ro"),
}
