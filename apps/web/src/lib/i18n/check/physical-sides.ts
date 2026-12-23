const VALUE = String.raw`(?:\d|\[|\(|px\b|auto\b|full\b)`

const PHYSICAL_CLASSES: readonly RegExp[] = [
  new RegExp(String.raw`(?<![\w-])-?(?:scroll-)?[mp][lr]-${VALUE}[^\s"\x60]*`, "g"),
  new RegExp(String.raw`(?<![\w-])-?(?:left|right)-(?!1/2|\[50%\])${VALUE}[^\s"\x60]*`, "g"),
  /(?<![\w-])(?:border-[lr]|rounded-(?:[lr]|[tb][lr]))(?![\w])[^\s"`]*/g,
  /(?<![\w-])(?:text|float|clear)-(?:left|right)(?![\w-])/g,
  /(?<![\w-]|\[side=\w+\]:)slide-(?:in-from|out-to)-(?:left|right)[^\s"`]*/g,
]

const EXPLAINED = /physical side/i

export type PhysicalSide = { line: number; found: string }

/**
 * Tailwind classes that name left or right, which stay on the wrong side in Arabic: use ms-, me-, ps-, pe-, start-,
 * end-, border-s, rounded-e, text-start… A comment "Physical side: why" on the same line or above accepts them.
 */
export function physicalSides(source: string): PhysicalSide[] {
  const lines = source.split("\n")
  return lines.flatMap((text, index) => {
    if (EXPLAINED.test(text) || EXPLAINED.test(lines[index - 1] ?? "")) return []
    return PHYSICAL_CLASSES.flatMap((pattern) =>
      [...text.matchAll(pattern)].map(([found]) => ({ line: index + 1, found })),
    )
  })
}
