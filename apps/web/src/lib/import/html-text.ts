export type NoteText = {
  text: string
  lost: { formatting: boolean; images: number; table: boolean }
}

const LATIN_1_NAMES =
  "nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml"
const LATIN_1_START = 160

const ENTITIES = new Map<string, string>([
  ...LATIN_1_NAMES.split(" ").map((name, index): [string, string] => [
    name,
    String.fromCodePoint(LATIN_1_START + index),
  ]),
  ["amp", "&"],
  ["lt", "<"],
  ["gt", ">"],
  ["quot", '"'],
  ["apos", "'"],
  ["OElig", "Œ"],
  ["oelig", "œ"],
  ["Scaron", "Š"],
  ["scaron", "š"],
  ["Yuml", "Ÿ"],
  ["ensp", "\u2002"],
  ["emsp", "\u2003"],
  ["thinsp", "\u2009"],
  ["zwnj", "\u200c"],
  ["zwj", "\u200d"],
  ["ndash", "–"],
  ["mdash", "—"],
  ["lsquo", "‘"],
  ["rsquo", "’"],
  ["sbquo", "‚"],
  ["ldquo", "“"],
  ["rdquo", "”"],
  ["bdquo", "„"],
  ["dagger", "†"],
  ["bull", "•"],
  ["hellip", "…"],
  ["lsaquo", "‹"],
  ["rsaquo", "›"],
  ["euro", "€"],
  ["trade", "™"],
  ["larr", "←"],
  ["rarr", "→"],
  ["harr", "↔"],
  ["minus", "−"],
  ["le", "≤"],
  ["ge", "≥"],
  ["ne", "≠"],
])

const ENTITY = /&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|([a-z][a-z0-9]{1,31}));?/gi
const TOKEN = /<!--[\s\S]*?(?:-->|$)|<[!?][^>]*>|<(\/?)([a-z][a-z0-9:-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/gi
const HIDDEN_ELEMENT = /<(script|style|head|title)\b[^>]*>[\s\S]*?<\/\1\s*>/gi

const BLOCKS = new Set(
  "address article blockquote dd div dl dt figure footer h1 h2 h3 h4 h5 h6 header hr li main ol p pre section table tr ul".split(
    " ",
  ),
)
const FORMATTING = new Set(
  "b strong i em u s strike del mark font h1 h2 h3 h4 h5 h6 blockquote code sup sub".split(" "),
)
const MAX_CODE_POINT = 0x10ffff

function fromCodePoint(code: number, raw: string): string {
  const isValid = code > 0 && code <= MAX_CODE_POINT && (code < 0xd800 || code > 0xdfff)
  return isValid ? String.fromCodePoint(code) : raw
}

export function decodeEntities(text: string): string {
  return text.replace(ENTITY, (raw: string, hex?: string, decimal?: string, name?: string) => {
    if (hex !== undefined) return fromCodePoint(Number.parseInt(hex, 16), raw)
    if (decimal !== undefined) return fromCodePoint(Number(decimal), raw)
    return ENTITIES.get(name ?? "") ?? raw
  })
}

function attribute(attributes: string, name: string): string {
  const match = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, "i").exec(attributes)
  return decodeEntities(match?.[1] ?? match?.[2] ?? match?.[3] ?? "").trim()
}

type ListLevel = { ordered: boolean; count: number }

const EDGE_SPACES = /^[ \t\r\n\f]+|[ \t\r\n\f]+$/g

class TextWriter {
  private readonly chunks: string[] = []
  private newlines = 0
  private hasSpace = false
  private startsLine = true
  private isEmpty = true

  /** Goes to a new line, unless already there. */
  breakLine(): void {
    this.hasSpace = false
    if (this.startsLine) return
    this.newlines = Math.max(this.newlines, 1)
  }

  addLine(): void {
    this.hasSpace = false
    this.newlines += 1
  }

  private push(text: string): void {
    this.chunks.push(this.isEmpty ? "" : "\n".repeat(this.newlines), text)
    this.newlines = 0
    this.isEmpty = false
  }

  /** A bullet: the text of the item stays on its line. */
  writeMarker(marker: string): void {
    this.push(marker)
    this.startsLine = true
  }

  writeVerbatim(text: string): void {
    if (text === "") return
    this.push(text)
    this.startsLine = false
    this.hasSpace = false
  }

  write(text: string): void {
    const collapsed = text.replace(/[ \t\r\n\f]+/g, " ")
    const visible = collapsed.replace(EDGE_SPACES, "")
    const startsLine = this.startsLine || this.newlines > 0
    if (visible === "") {
      this.hasSpace ||= collapsed !== "" && !startsLine
      return
    }
    const isSpaced = !startsLine && (this.hasSpace || collapsed.startsWith(" "))
    this.push(isSpaced ? ` ${visible}` : visible)
    this.startsLine = false
    this.hasSpace = collapsed.endsWith(" ")
  }

  get length(): number {
    return this.chunks.length
  }

  textSince(index: number): string {
    return this.chunks.slice(index).join("").trim()
  }

  toString(): string {
    return this.chunks.join("")
  }
}

function sameAddress(text: string, href: string): boolean {
  const bare = (value: string) =>
    value
      .replace(/^(?:https?:\/\/|mailto:|tel:)/i, "")
      .replace(/\/$/, "")
      .toLowerCase()
  return bare(text) === bare(href)
}

function tidy(text: string): string {
  return text
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
}

/** Readable plain text for the HTML that Outlook and To Do write in notes. */
export function htmlToText(html: string): NoteText {
  const source = html.replace(HIDDEN_ELEMENT, "")
  const writer = new TextWriter()
  const lists: ListLevel[] = []
  const links: { href: string; start: number }[] = []
  const lost = { formatting: false, images: 0, table: false }
  let preformatted = 0

  const openItem = () => {
    const level = lists.at(-1)
    if (level) level.count += 1
    const indent = "  ".repeat(Math.max(0, lists.length - 1))
    writer.writeMarker(`${indent}${level?.ordered ? `${level.count}.` : "-"} `)
  }

  const closeLink = () => {
    const link = links.pop()
    if (!link || link.href === "" || link.href.startsWith("#")) return
    const text = writer.textSince(link.start)
    if (text === "") writer.write(link.href)
    else if (!sameAddress(text, link.href)) writer.write(` (${link.href})`)
  }

  const openTag = (name: string, attributes: string) => {
    if (name === "br") writer.addLine()
    else if (name === "li") openItem()
    else if (name === "a") links.push({ href: attribute(attributes, "href"), start: writer.length })
    else if (name === "img") {
      lost.images += 1
      const alt = attribute(attributes, "alt")
      if (alt !== "") writer.write(`[${alt}]`)
    } else if (name === "td" || name === "th") writer.write(" ")
    if (name === "ul" || name === "ol") lists.push({ ordered: name === "ol", count: 0 })
    if (name === "pre") preformatted += 1
    if (name === "table") lost.table = true
    if (FORMATTING.has(name)) lost.formatting = true
  }

  const closeTag = (name: string) => {
    if (name === "a") closeLink()
    if (name === "ul" || name === "ol") lists.pop()
    if (name === "pre") preformatted = Math.max(0, preformatted - 1)
  }

  const writeText = (text: string) => {
    if (preformatted > 0) writer.writeVerbatim(text)
    else writer.write(text)
  }

  let position = 0
  for (const match of source.matchAll(TOKEN)) {
    writeText(decodeEntities(source.slice(position, match.index)))
    position = match.index + match[0].length
    const name = match[2]?.toLowerCase()
    if (name === undefined) continue
    const closing = match[1] === "/"
    if (closing) closeTag(name)
    if (BLOCKS.has(name)) writer.breakLine()
    if (!closing) openTag(name, match[3] ?? "")
  }
  writeText(decodeEntities(source.slice(position)))
  return { text: tidy(writer.toString()), lost }
}
