import type { Language } from "@tickleaf/core"
import { missingPaths } from "../merge"
import { PLURAL_FORMS } from "../plural-forms"
import { observePlurals } from "../text-tools"
import { isTextFunction, type Leaf, leavesOf, stringsIn, type TextFunction } from "./leaves"
import { looksOverlong, maxWidthOf } from "./lengths"
import { countsFor, neutralValue, type Parameter, type Parameters, sampleCalls } from "./parameters"
import { isReadByQuickAdd, sameAsEnglish, textProblems, widthOf } from "./text-rules"

export type Problem = { path: string; level: "missing" | "error" | "warning"; message: string }

export type Sources = { english: unknown; french: unknown; parameters: Parameters }

type Written = { path: string; text: string; english: string; french: string }

type SourceFunctions = { english: TextFunction; french: TextFunction; parameters: readonly Parameter[] }

const HINT_TOKENS = "quickAdd.hintTokens"

function error(path: string, message: string): Problem {
  return { path, level: "error", message }
}

function warning(path: string, message: string): Problem {
  return { path, level: "warning", message }
}

function lengthProblems({ path, text, english, french }: Written): Problem[] {
  const width = widthOf(text)
  const allowed = maxWidthOf(path)
  if (allowed !== null) {
    return width <= allowed ? [] : [error(path, `${width} letters wide, at most ${allowed} fit: ${text}`)]
  }
  const sourceWidth = Math.max(widthOf(english), widthOf(french))
  return looksOverlong(width, sourceWidth) ? [warning(path, `much longer than the source: ${text}`)] : []
}

function copyProblems({ path, text, english, french }: Written): Problem[] {
  if (english === french) return []
  const copied = sameAsEnglish(text, english)
  if (copied === null) return []
  return [copied === "sentence" ? error(path, `not translated: ${text}`) : warning(path, `same as English: ${text}`)]
}

function writtenProblems(language: Language, written: Written): Problem[] {
  return [
    ...textProblems(language, written.text, written.english).map((message) =>
      error(written.path, `${message}: ${written.text}`),
    ),
    ...(language === "en" || language === "fr" ? [] : copyProblems(written)),
    ...lengthProblems(written),
  ]
}

type Called = { texts: string[]; usesPlural: boolean; missingForms: Set<string>; failure: string | null }

function callAll(language: Language, text: TextFunction, calls: readonly unknown[][]): Called {
  const called: Called = { texts: [], usesPlural: false, missingForms: new Set(), failure: null }
  observePlurals((usedLanguage, forms) => {
    called.usesPlural = true
    if (usedLanguage !== language) called.failure = `uses the plurals of "${usedLanguage}": see textTools()`
    for (const form of PLURAL_FORMS[language]) if (!(form in forms)) called.missingForms.add(form)
  })
  try {
    called.texts = calls.map((args) => String(text(...args)))
  } catch (caught) {
    called.failure = `fails: ${caught instanceof Error ? caught.message : String(caught)}`
  } finally {
    observePlurals(null)
  }
  return called
}

function lostNames(text: string, english: string): string[] {
  const names = new Set(english.match(/‹[^›]*›/g) ?? [])
  return [...names].filter((name) => !text.includes(name))
}

/** Does the English text change with the number, beyond the number itself? */
function dependsOnNumber({ english, parameters }: SourceFunctions): boolean {
  const textFor = (varied: number, count: number) => {
    const args = parameters.map((parameter, index) => (index === varied ? count : neutralValue(parameter)))
    return String(english(...args)).replace(/\d+/g, "#")
  }
  return parameters.some(({ type }, index) => type === "number" && textFor(index, 1) !== textFor(index, 3))
}

function functionProblems(language: Language, path: string, text: TextFunction, sources: SourceFunctions): Problem[] {
  const calls = sampleCalls(sources.parameters, countsFor(language))
  const called = callAll(language, text, calls)
  if (called.failure !== null) return [error(path, called.failure)]
  const problems = called.texts.flatMap((result, index) => {
    const args = calls[index] ?? []
    const english = String(sources.english(...args))
    const lost = lostNames(result, english)
    return [
      ...(lost.length > 0 ? [error(path, `lacks ${lost.join(", ")}: ${result}`)] : []),
      ...writtenProblems(language, { path, text: result, english, french: String(sources.french(...args)) }),
    ]
  })
  if (called.missingForms.size > 0) {
    problems.push(error(path, `plural forms missing: ${[...called.missingForms].join(", ")}`))
  }
  const isSource = language === "en" || language === "fr"
  if (!isSource && PLURAL_FORMS[language].length > 1 && dependsOnNumber(sources) && !called.usesPlural) {
    problems.push(error(path, "changes with the number: build it with plural()"))
  }
  return problems
}

function hintProblems(language: Language, tokens: readonly unknown[]): Problem[] {
  return tokens
    .filter((token) => !isReadByQuickAdd(String(token), language))
    .map((token) => error(HINT_TOKENS, `quick add does not read "${token}" in this language`))
}

function stringProblems(language: Language, leaf: Leaf, english: unknown, french: unknown): Problem[] {
  const textsOf = (value: unknown) =>
    new Map(stringsIn({ path: leaf.path, value }).map(({ path, text }) => [path, text]))
  const [englishTexts, frenchTexts] = [textsOf(english), textsOf(french)]
  return stringsIn(leaf).flatMap(({ path, text }) => {
    const reference = englishTexts.get(path)
    if (reference === undefined) return []
    return writtenProblems(language, { path, text, english: reference, french: frenchTexts.get(path) ?? "" })
  })
}

function kindOf(value: unknown): string {
  return Array.isArray(value) ? `list of ${value.length}` : typeof value
}

type Indexed = { english: ReadonlyMap<string, unknown>; french: ReadonlyMap<string, unknown>; parameters: Parameters }

function leafProblems(language: Language, leaf: Leaf, sources: Indexed): Problem[] {
  const { path, value } = leaf
  const [english, french] = [sources.english.get(path), sources.french.get(path)]
  if (value === undefined) return []
  if (english === undefined) return [error(path, "unknown text: removed or misspelled")]
  if (path === HINT_TOKENS && Array.isArray(value)) return hintProblems(language, value)
  if (kindOf(value) !== kindOf(english)) return [error(path, `${kindOf(value)} instead of ${kindOf(english)}`)]
  if (isTextFunction(value) && isTextFunction(english) && isTextFunction(french)) {
    const parameters = sources.parameters.get(path) ?? []
    return functionProblems(language, path, value, { english, french, parameters })
  }
  return stringProblems(language, leaf, english, french)
}

function indexed(dictionary: unknown): Map<string, unknown> {
  return new Map(leavesOf(dictionary).map(({ path, value }) => [path, value]))
}

function describe(value: unknown): string {
  return isTextFunction(value) ? value.toString().replace(/\s+/g, " ") : JSON.stringify(value)
}

/** Everything wrong in the texts of one language, missing ones included. */
export function checkTranslation(language: Language, translation: unknown, sources: Sources): Problem[] {
  const byPath = { english: indexed(sources.english), french: indexed(sources.french), parameters: sources.parameters }
  const missing = missingPaths(sources.english, translation).map(
    (path): Problem => ({ path, level: "missing", message: `English: ${describe(byPath.english.get(path))}` }),
  )
  const found = leavesOf(translation).flatMap((leaf) => leafProblems(language, leaf, byPath))
  const unique = new Map([...missing, ...found].map((problem) => [`${problem.path} ${problem.message}`, problem]))
  return [...unique.values()]
}
