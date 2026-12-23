import { isTree } from "./merge"

const FIRST_STRONG_ISOLATE = "\u2068"
const POP_DIRECTIONAL_ISOLATE = "\u2069"

/** For a file that other programs read, where the invisible marks of isolateNames would get in the way. */
export function withoutIsolates(text: string): string {
  return text.replace(/[\u2068\u2069]/g, "")
}

/** Another text of the interface, already in order: isolated again, "every month, first Monday" would swap its parts. */
function isMadeOfTexts(argument: string): boolean {
  return argument === "" || argument.includes(FIRST_STRONG_ISOLATE)
}

function isolatedText(text: string): string {
  return `${FIRST_STRONG_ISOLATE}${text}${POP_DIRECTIONAL_ISOLATE}`
}

function isolated(argument: unknown): unknown {
  if (typeof argument === "string") return isMadeOfTexts(argument) ? argument : isolatedText(argument)
  return Array.isArray(argument) ? argument.map(isolated) : argument
}

function isolatedValue(value: unknown): unknown {
  if (typeof value === "function") return (...args: unknown[]) => value(...args.map(isolated))
  return isTree(value)
    ? Object.fromEntries(Object.entries(value).map(([key, child]) => [key, isolatedValue(child)]))
    : value
}

/**
 * In a right-to-left text, a task title in French or English would drag the punctuation around it to the wrong side:
 * the names given to a text keep their own direction.
 */
export function isolateNames<T>(dictionary: T): T {
  return isolatedValue(dictionary) as T
}
