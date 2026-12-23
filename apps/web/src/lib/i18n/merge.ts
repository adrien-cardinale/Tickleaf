import type { Dictionary, Translation } from "./dictionary"

type Tree = { readonly [key: string]: unknown }

export function isTree(value: unknown): value is Tree {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

/** An older translation may have a shorter list ("export.columns"): its items would not be the ones expected. */
function isMissing(reference: unknown, translated: unknown): boolean {
  if (translated === undefined) return true
  return Array.isArray(reference) && Array.isArray(translated) && translated.length < reference.length
}

function merged(base: Tree, over: Tree): Tree {
  const result: Record<string, unknown> = { ...base }
  for (const [key, value] of Object.entries(over)) {
    const below = result[key]
    if (!isMissing(below, value)) result[key] = isTree(value) && isTree(below) ? merged(below, value) : value
  }
  return result
}

/** Fills the texts a translation doesn't have yet with the English ones. */
export function withEnglish(translation: Translation, english: Dictionary): Dictionary {
  return merged(english, translation) as Dictionary
}

/** The paths of `reference` that `translation` lacks, such as "views.today.title". */
export function missingPaths(reference: unknown, translation: unknown, path = ""): string[] {
  if (isMissing(reference, translation)) return isTree(reference) ? leafPaths(reference, path) : [path]
  if (!isTree(reference) || !isTree(translation)) return []
  return Object.keys(reference).flatMap((key) => missingPaths(reference[key], translation[key], childPath(path, key)))
}

export function childPath(path: string, key: string): string {
  return path === "" ? key : `${path}.${key}`
}

function leafPaths(tree: Tree, path: string): string[] {
  return Object.entries(tree).flatMap(([key, value]) =>
    isTree(value) ? leafPaths(value, childPath(path, key)) : [childPath(path, key)],
  )
}
