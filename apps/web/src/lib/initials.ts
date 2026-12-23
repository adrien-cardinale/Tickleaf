function firstLetter(word: string): string {
  return ([...word][0] ?? "").toLocaleUpperCase()
}

/** One or two letters for a person: "Léa Martin" gives LM, "Léa" gives L. */
export function initials(name: string): string {
  const words = name.split(/[\s-]+/).filter((word) => /^[\p{L}\d]/u.test(word))
  const first = words[0]
  const last = words[words.length - 1]
  if (first === undefined || last === undefined) return firstLetter(name.trim()) || "?"
  return words.length === 1 ? firstLetter(first) : firstLetter(first) + firstLetter(last)
}
