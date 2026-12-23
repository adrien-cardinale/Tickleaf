import { useSyncExternalStore } from "react"
import type { OwnCopy } from "@/lib/sharing"

const STORAGE_KEY = "tickleaf.lists-kept-apart"

const listeners = new Set<() => void>()

type Pair = Pick<OwnCopy, "mineId" | "sharedId">

function keyOf({ mineId, sharedId }: Pair): string {
  return `${mineId}/${sharedId}`
}

function stored(): string {
  return localStorage.getItem(STORAGE_KEY) ?? ""
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** The person wants both lists: they are not asked again on this device. */
export function keepApart(pair: Pair): void {
  localStorage.setItem(STORAGE_KEY, [...new Set([...stored().split(" "), keyOf(pair)])].join(" ").trim())
  for (const listener of listeners) listener()
}

export function useIsKeptApart(): (pair: Pair) => boolean {
  const kept = new Set(useSyncExternalStore(subscribe, stored).split(" "))
  return (pair) => kept.has(keyOf(pair))
}
