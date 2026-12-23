type Measure = { value: string; label: string; detail?: string }
type Results = { note?: string; items: Measure[] }

function element<Tag extends keyof HTMLElementTagNameMap>(tag: Tag, text = ""): HTMLElementTagNameMap[Tag] {
  const created = document.createElement(tag)
  created.textContent = text
  return created
}

function sectionOf(id: string): HTMLElement {
  const section = document.getElementById(id)
  if (!section) throw new Error(`Missing in the page: #${id}`)
  return section
}

const INLINE = /\*\*(?<bold>[^*]+)\*\*|`(?<code>[^`]+)`|\[(?<label>[^\]]+)\]\((?<url>https:[^)\s]+)\)/g

/** Bold, code and links. Everything else is plain text. */
function inline(text: string): (Node | string)[] {
  const parts: (Node | string)[] = []
  let read = 0
  for (const match of text.matchAll(INLINE)) {
    parts.push(text.slice(read, match.index))
    read = match.index + match[0].length
    const { bold, code, label, url } = match.groups ?? {}
    if (bold) parts.push(element("strong", bold))
    else if (code) parts.push(element("code", code))
    else if (label && url) {
      const link = element("a", label)
      link.href = url
      link.target = "_blank"
      link.rel = "noreferrer"
      parts.push(link)
    }
  }
  return [...parts, text.slice(read)]
}

const ITEM = /^(?:(?<number>\d+)\.|-)\s+(?<text>.*)$/

/** The few signs of Markdown that needs.md uses: titles, lists, paragraphs. */
export function readNotes(source: string): HTMLElement[] {
  const blocks: HTMLElement[] = []
  let list: HTMLElement | null = null
  for (const line of source.split("\n").map((one) => one.trim())) {
    const { number, text } = ITEM.exec(line)?.groups ?? {}
    if (text === undefined) {
      list = null
      if (line === "") continue
      const block = element(line.startsWith("#") ? "h3" : "p")
      block.append(...inline(line.replace(/^#+\s*/, "")))
      blocks.push(block)
      continue
    }
    if (!list) {
      list = element(number ? "ol" : "ul")
      blocks.push(list)
    }
    const item = element("li")
    item.append(...inline(text))
    list.append(item)
  }
  return blocks
}

async function readFile(name: string): Promise<string> {
  const response = await fetch(new URL(name, document.baseURI))
  if (!response.ok) throw new Error(`${name}: ${response.status}`)
  return response.text()
}

async function showResults(): Promise<void> {
  const { items, note } = JSON.parse(await readFile("results.json")) as Results
  if (items.length === 0) return
  const section = sectionOf("results")
  const list = element("ul")
  list.className = "measures"
  list.append(
    ...items.map(({ value, label, detail }) => {
      const item = element("li")
      item.append(element("strong", value), element("span", label))
      if (detail) item.append(element("small", detail))
      return item
    }),
  )
  section.append(list)
  if (note) section.append(element("p", note))
  section.hidden = false
}

async function showNeeds(): Promise<void> {
  const blocks = readNotes(await readFile("needs.md"))
  if (blocks.length === 0) return
  const section = sectionOf("needs")
  section.append(...blocks)
  section.hidden = false
}

/** The two texts that are written beside the page. A section without its file stays hidden. */
export function showNotes(): void {
  for (const work of [showResults(), showNeeds()]) work.catch((error: unknown) => console.warn(error))
}
