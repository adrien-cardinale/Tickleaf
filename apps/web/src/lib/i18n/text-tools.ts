import type { Language } from "@tickleaf/core"
import { defaultTag } from "./languages"
import type { PluralForms } from "./plural-forms"

type PluralObserver = (language: Language, forms: Partial<Record<Intl.LDMLPluralRule, string>>) => void

let regionalTag: { language: Language; tag: string } | null = null
let observer: PluralObserver | null = null

/** Numbers inside the texts of this language follow the region of the device. */
export function setRegionalNumbers(language: Language, tag: string): void {
  regionalTag = { language, tag }
}

/** For the checker, which verifies the forms that each text gives. */
export function observePlurals(next: PluralObserver | null): void {
  observer = next
}

function tagOf(language: Language): string {
  return regionalTag?.language === language ? regionalTag.tag : defaultTag(language)
}

/** The helpers a language file builds its texts with. */
export function textTools<L extends Language>(language: L) {
  let rules: Intl.PluralRules | undefined
  let numbers: Intl.NumberFormat | undefined
  let lists: Intl.ListFormat | undefined

  /** Writes a number with the digits and separators of the language. */
  const number = (value: number): string => {
    numbers ??= new Intl.NumberFormat(tagOf(language))
    return numbers.format(value)
  }

  /** Picks the form that fits the count; "#" in it becomes the count. */
  const plural = (count: number, forms: PluralForms<L>): string => {
    const given: Partial<Record<Intl.LDMLPluralRule, string>> = forms
    observer?.(language, given)
    rules ??= new Intl.PluralRules(language)
    const form = given[rules.select(count)] ?? given.other ?? given.many ?? ""
    return form.replaceAll("#", () => number(count))
  }

  /** Joins items the way the language does: "a, b and c". */
  const list = (items: readonly string[]): string => {
    lists ??= new Intl.ListFormat(tagOf(language), { type: "conjunction" })
    return lists.format(items)
  }

  return { number, plural, list }
}
