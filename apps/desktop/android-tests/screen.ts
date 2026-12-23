export type Bounds = { left: number; top: number; right: number; bottom: number }

export type ScreenNode = {
  /** What a screen reader can say: the text, the description or the hint. */
  labels: string[]
  className: string
  focused: boolean
  bounds: Bounds
}

export type Label = string | RegExp

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" }

function unescapeXml(text: string): string {
  return text.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (whole, decimal, hex, name) => {
    if (decimal) return String.fromCodePoint(Number(decimal))
    if (hex) return String.fromCodePoint(Number.parseInt(hex, 16))
    return ENTITIES[name] ?? whole
  })
}

function parseBounds(text: string): Bounds | null {
  const [left, top, right, bottom] = (text.match(/-?\d+/g) ?? []).map(Number)
  if (left === undefined || top === undefined || right === undefined || bottom === undefined) return null
  return { left, top, right, bottom }
}

function parseNode(tag: string): ScreenNode | null {
  const attributes = new Map(
    [...tag.matchAll(/([\w-]+)="([^"]*)"/g)].map(([, name = "", value = ""]) => [name, unescapeXml(value).trim()]),
  )
  const bounds = parseBounds(attributes.get("bounds") ?? "")
  if (bounds === null) return null
  return {
    labels: ["text", "content-desc", "hint"].map((name) => attributes.get(name) ?? "").filter((label) => label !== ""),
    className: attributes.get("class") ?? "",
    focused: attributes.get("focused") === "true",
    bounds,
  }
}

/** Reads what `uiautomator dump` writes. */
export function parseScreen(xml: string): ScreenNode[] {
  return [...xml.matchAll(/<node\s[^>]*>/g)].map(([tag]) => parseNode(tag)).filter((node) => node !== null)
}

export function hasLabel(node: ScreenNode, label: Label): boolean {
  return node.labels.some((text) => (typeof label === "string" ? text === label : label.test(text)))
}

/** The web page also describes elements it does not show: they have no area. */
export function isVisible({ bounds }: ScreenNode): boolean {
  return bounds.right > bounds.left && bounds.bottom > bounds.top
}

export function centerOf({ bounds }: ScreenNode): { x: number; y: number } {
  return { x: Math.round((bounds.left + bounds.right) / 2), y: Math.round((bounds.top + bounds.bottom) / 2) }
}

/** The top of the software keyboard in `dumpsys window`, or null while it is hidden. */
export function keyboardTop(windows: string): number | null {
  for (const line of windows.split("\n")) {
    const frame = line.match(/type=ime\b.*?frame=\[-?\d+,(\d+)\]\[\d+,(\d+)\].*?visible=true/i)
    if (frame && Number(frame[2]) > Number(frame[1])) return Number(frame[1])
  }
  return null
}

export function quoteForShell(text: string): string {
  return `'${text.replaceAll("'", `'\\''`)}'`
}
