import { isTextFunction, type Leaf, leavesOf } from "./leaves"

export type Parameter = { name: string; type: "number" | "rank" | "string" | "list"; nullable: boolean }

export type Parameters = ReadonlyMap<string, readonly Parameter[]>

const PARAMETER = String.raw`\s*\w+: (?:readonly )?\w+(?:\[\])?(?: \| null)?,?`
const HEADER = new RegExp(String.raw`: \(((?:${PARAMETER})+\s*)\)\s*=>`, "g")

/** "index" is a rank (first, second… last), not a quantity: it calls for no plural. */
function typeOf(name: string, type: string): Parameter["type"] {
  if (type.includes("[]")) return "list"
  if (!type.startsWith("number")) return "string"
  return name === "index" ? "rank" : "number"
}

function parseParameter(source: string): Parameter {
  const [name = "", type = ""] = source.split(":").map((part) => part.trim())
  return { name, type: typeOf(name, type), nullable: type.endsWith("| null") }
}

function parseHeader(header: string): Parameter[] {
  return header
    .split(",")
    .filter((part) => part.trim() !== "")
    .map(parseParameter)
}

/**
 * The types of the parameters only exist in the source of the French texts: its functions are read in order, which is
 * also the order of the object.
 */
export function readParameters(frenchSource: string, french: unknown): Parameters {
  const headers = [...frenchSource.matchAll(HEADER)].map((match) => parseHeader(String(match[1])))
  const functions = leavesOf(french).filter(({ value }) => isTextFunction(value))
  if (headers.length !== functions.length) {
    throw new Error(
      `fr.ts: ${functions.length} functions but ${headers.length} parameter lists read; write each as "key: (name: string) =>"`,
    )
  }
  return new Map(functions.map(({ path }: Leaf, index) => [path, headers[index] ?? []]))
}

const TYPICAL_COUNTS = [0, 1, 2, 3, 5, 11, 21, 60, 100, 1440, 2880]
const OTHER_COUNT = 7
const RANKS = [1, 2, 3, 4, -1]

/** Counts that reach every plural form of the language. */
export function countsFor(language: string): number[] {
  const rules = new Intl.PluralRules(language)
  const firstOf = new Map<string, number>()
  for (let count = 0; count < 200; count += 1) {
    const form = rules.select(count)
    if (!firstOf.has(form)) firstOf.set(form, count)
  }
  return [...new Set([...TYPICAL_COUNTS, ...firstOf.values()])].sort((a, b) => a - b)
}

/** A neutral value, easy to find in the result; its "#" shows a name put inside the forms of plural(). */
export function neutralValue({ name, type }: Parameter): unknown {
  if (type === "number") return OTHER_COUNT
  if (type === "rank") return 1
  return type === "list" ? ["‹#first›", "‹#second›"] : `‹#${name}›`
}

function valuesOf(parameter: Parameter, counts: readonly number[]): unknown[] {
  const sampled = { number: counts, rank: RANKS, string: null, list: null }[parameter.type]
  const values = sampled === null ? [neutralValue(parameter)] : [...sampled]
  return parameter.nullable ? [...values, null] : values
}

/** Calls to try: each parameter varies in turn, the others keep a neutral value. */
export function sampleCalls(parameters: readonly Parameter[], counts: readonly number[]): unknown[][] {
  const base = parameters.map(neutralValue)
  return parameters.flatMap((parameter, index) =>
    valuesOf(parameter, counts).map((value) => base.map((kept, at) => (at === index ? value : kept))),
  )
}
