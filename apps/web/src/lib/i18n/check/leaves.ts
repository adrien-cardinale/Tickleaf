import { childPath, isTree } from "../merge"

export type TextFunction = (...args: unknown[]) => unknown

/** A text of a dictionary: a string, a list or a function, with its path ("toast.undo"). */
export type Leaf = { path: string; value: unknown }

export function leavesOf(value: unknown, path = ""): Leaf[] {
  if (!isTree(value)) return [{ path, value }]
  return Object.entries(value).flatMap(([key, child]) => leavesOf(child, childPath(path, key)))
}

export function isTextFunction(value: unknown): value is TextFunction {
  return typeof value === "function"
}

/** The strings inside a leaf that is not a function; "" is the leaf itself. */
export function stringsIn({ path, value }: Leaf): { path: string; text: string }[] {
  if (typeof value === "string") return [{ path, text: value }]
  if (typeof value !== "object" || value === null) return []
  return Object.entries(value).flatMap(([key, child]) => stringsIn({ path: `${path}[${key}]`, value: child }))
}
