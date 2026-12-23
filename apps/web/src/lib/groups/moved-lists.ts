// Sharing a list, or no longer sharing it, gives it another id. A page still open on the old one follows it.
const moved = new Map<string, string>()

export function recordMovedList(from: string, to: string): void {
  moved.set(from, to)
}

export function movedListId(id: string): string | null {
  return moved.get(id) ?? null
}
