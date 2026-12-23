import { type Language, parseQuickAdd } from "@tickleaf/core"
import { en } from "../en"

const SCRIPTS: Partial<Record<Language, RegExp>> = {
  ar: /\p{Script=Arabic}/u,
  bg: /\p{Script=Cyrillic}/u,
  el: /\p{Script=Greek}/u,
  fa: /\p{Script=Arabic}/u,
  he: /\p{Script=Hebrew}/u,
  hi: /\p{Script=Devanagari}/u,
  ja: /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u,
  ko: /\p{Script=Hangul}/u,
  ru: /\p{Script=Cyrillic}/u,
  th: /\p{Script=Thai}/u,
  uk: /\p{Script=Cyrillic}/u,
  ur: /\p{Script=Arabic}/u,
  "zh-Hans": /\p{Script=Han}/u,
  "zh-Hant": /\p{Script=Han}/u,
}

const FORBIDDEN: readonly [RegExp, string][] = [
  [/["']/, "straight quote: use the quotation marks and the apostrophe of the language"],
  [/\.\.\./, 'three dots: use "…"'],
  [/—/, "em dash: use a comma, a colon or two sentences"],
  [/ {2}/, "two spaces in a row"],
  [/^\s|\s$/, "space at the start or the end"],
  [/[\p{Cc}\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff\ufffd]/u, "control character (the app handles the direction)"],
  [/\{\w+\}|%[sd]|\$\{/, "placeholder left as text"],
  [/<\/?\w+>/, "HTML tag"],
  [/undefined|NaN|\[object/, "value missing in the text"],
]

const FRENCH_SPACES: readonly [RegExp, string][] = [
  [/«(?!\u00a0)|(?<!\u00a0)»/, "« and » need a no-break space (U+00A0) inside"],
  [/ [?!:;]/, "ordinary space before ? ! : or ;: use a no-break space (U+00A0)"],
  [/[\p{L}\p{N})»›][?!;]|[\p{L}\p{N})»›]:(?=\s|$)/u, "no-break space (U+00A0) missing before ? ! : or ;"],
]

// »Slovenian« opens with the other one: only the pairs that open with « are looked at.
const OTHER_SPACES: readonly [RegExp, string][] = [
  [/ [!:;]| \?$/, "space before ? ! : or ;"],
  [/^[^»]*«(?: |[^»]* »)/, "ordinary space inside « »: none, or a no-break space (U+00A0)"],
]

/** Spaces around punctuation: where they go depends on the language, and none may let a line break there. */
function spacingProblems(language: Language, text: string): string[] {
  const rules = language === "fr" ? FRENCH_SPACES : OTHER_SPACES
  return rules.filter(([pattern]) => pattern.test(text)).map(([, reason]) => reason)
}

const FROZEN_TERMS = new RegExp(
  String.raw`${en.app.name}|IndexedDB|iPhone|iPad|App Store|GitHub|Microsoft|To Do|Claude Code|Android|\bAPK\b|\bCSV\b|\bMCP\b|\bQR\b|\bP[1-4]\b|https?:\/\/|XXXX`,
  "g",
)
/** The everyday name of a QR code in Simplified Chinese, without the Latin letters. */
const CHINESE_QR_CODE = "二维码"
const SAMPLE_NAMES = /‹[^›]*›/g
const UNITS = /\b(?:m|km|min|h)\b/g

const ZEROS = ["0", "٠", "۰", "०", "๐"].map((zero) => zero.charCodeAt(0))

function asciiDigit(digit: string): string {
  const code = digit.charCodeAt(0)
  const zero = ZEROS.find((start) => code >= start && code <= start + 9)
  return zero === undefined ? digit : String(code - zero)
}

/** Whole numbers in a text, without the 0, 1 and 2 that a language may write in words. */
function numbersIn(text: string): Set<string> {
  const ascii = text.replace(/\p{Nd}/gu, asciiDigit).replace(/(?<=\d)[.,٬\s’](?=\d{3}(?!\d))/g, "")
  return new Set([...ascii.matchAll(/\d+/g)].map(([number]) => number).filter((number) => Number(number) > 2))
}

function frozenTerms(text: string): Set<string> {
  return new Set([...text.replaceAll(CHINESE_QR_CODE, " QR ").matchAll(FROZEN_TERMS)].map(([term]) => term))
}

function lost(expected: ReadonlySet<string>, found: ReadonlySet<string>): string {
  return [...expected].filter((item) => !found.has(item)).join(", ")
}

/** The words of a text that a translator can change. */
function ownWords(text: string): string {
  return text.replace(FROZEN_TERMS, "").replace(SAMPLE_NAMES, "").replace(UNITS, "").trim()
}

function lacksItsScript(language: Language, text: string, english: string): boolean {
  const script = SCRIPTS[language]
  return script !== undefined && !script.test(text) && text !== english && /\p{L}{2}/u.test(ownWords(text))
}

export function textProblems(language: Language, text: string, english: string): string[] {
  const problems = FORBIDDEN.filter(([pattern]) => pattern.test(text)).map(([, reason]) => reason)
  problems.push(...spacingProblems(language, text))
  const terms = lost(frozenTerms(english), frozenTerms(text))
  const numbers = lost(numbersIn(english), numbersIn(text))
  if (text.trim() === "") problems.push("empty text")
  if (text !== text.normalize("NFC")) problems.push("letters and accents are not composed (NFC)")
  if (terms !== "") problems.push(`must keep ${terms}`)
  if (numbers !== "") problems.push(`must keep the numbers ${numbers}`)
  if (lacksItsScript(language, text, english)) problems.push("not written in the script of the language")
  return problems
}

/** A sentence identical to English is a forgotten text; a single word may be the same ("Status"). */
export function sameAsEnglish(text: string, english: string): "sentence" | "word" | null {
  const words = ownWords(english)
  if (text !== english || !/\p{L}/u.test(words)) return null
  return /\p{L}\s+\p{L}/u.test(words) ? "sentence" : "word"
}

const WIDE = /[\u1100-\u115f\u2e80-\u303e\u3041-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60]/u
const NO_WIDTH = /\p{Mn}|\p{Cf}/u

/** Width in Latin letters: Chinese, Japanese and Korean signs count double, marks count for nothing. */
export function widthOf(text: string): number {
  return [...text].reduce((width, letter) => width + (NO_WIDTH.test(letter) ? 0 : WIDE.test(letter) ? 2 : 1), 0)
}

const TODAY = "2026-10-16"
const PRIORITY_RANGE = /^p1\s?…\s?p4$/

/** A hint chip promises that quick add reads it: nothing of it may stay in the title. */
export function isReadByQuickAdd(token: string, language: Language): boolean {
  return PRIORITY_RANGE.test(token) || parseQuickAdd(`Test ${token}`, TODAY, language).title === "Test"
}
