import type { ActiveLocale } from "./active"
import { en } from "./en"
import { isTree } from "./merge"

/** Development only: texts 40 % longer, left to right or right to left. Set "tickleaf.language" to one of these. */
const PSEUDO_LOCALES = ["en-XA", "ar-XB"] as const

type PseudoLocale = (typeof PSEUDO_LOCALES)[number]

const EXTRA_LENGTH = 0.4
const ACCENTED: Record<string, string> = {
  a: "á",
  e: "é",
  i: "í",
  o: "ó",
  u: "ú",
  A: "Á",
  E: "É",
  O: "Ó",
  U: "Ú",
  I: "Í",
}
const FILLER = "xyzw"
const RIGHT_TO_LEFT_OVERRIDE = "\u202e"
const POP_DIRECTIONAL = "\u202c"

export function isPseudoLocale(value: unknown): value is PseudoLocale {
  return (PSEUDO_LOCALES as readonly unknown[]).includes(value)
}

function lengthened(text: string): string {
  const extra = Math.ceil(text.length * EXTRA_LENGTH)
  return text + FILLER.repeat(Math.ceil(extra / FILLER.length)).slice(0, extra)
}

function pseudo(text: string, locale: PseudoLocale): string {
  const accented = lengthened(text.replace(/[aeiouAEIOU]/g, (letter) => ACCENTED[letter] ?? letter))
  return locale === "ar-XB" ? `${RIGHT_TO_LEFT_OVERRIDE}${accented}${POP_DIRECTIONAL}` : accented
}

function translated(value: unknown, locale: PseudoLocale): unknown {
  if (typeof value === "string") return pseudo(value, locale)
  if (typeof value === "function") return (...args: unknown[]) => pseudo(String(value(...args)), locale)
  if (Array.isArray(value)) return value.map((item) => translated(item, locale))
  if (!isTree(value)) return value
  return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, translated(child, locale)]))
}

export function loadPseudoLocale(locale: PseudoLocale, tag: string): ActiveLocale {
  return { language: "en", tag, rightToLeft: locale === "ar-XB", dictionary: translated(en, locale) as typeof en }
}
