import { describe, expect, test } from "bun:test"
import { centerOf, hasLabel, isVisible, keyboardTop, parseScreen, quoteForShell } from "./screen"

const DUMP = `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation="0">
<node index="0" text="" class="android.webkit.WebView" content-desc="" focused="false" bounds="[0,0][1080,2400]">
<node index="0" text="Reminder At the due time" class="android.widget.Button" content-desc="" focused="false" bounds="[40,100][1040,200]" />
<node index="1" text="" hint="Add a task" class="android.widget.EditText" content-desc="" focused="true" bounds="[40,300][1040,400]" />
<node index="2" text="Bread &amp; &quot;milk&quot; &#8217;" class="android.view.View" content-desc="" focused="false" bounds="[0,2400][1080,2400]" />
</node></hierarchy>`

describe("lecture de l'écran Android", () => {
  const nodes = parseScreen(DUMP)

  test("retrouve un élément par son texte ou son indication", () => {
    expect(nodes.filter((node) => hasLabel(node, /^Reminder/))).toHaveLength(1)
    expect(nodes.find((node) => hasLabel(node, "Add a task"))?.focused).toBe(true)
  })

  test("décode les entités XML", () => {
    expect(nodes.some((node) => hasLabel(node, 'Bread & "milk" ’'))).toBe(true)
  })

  test("écarte ce qui n'a pas de surface à l'écran", () => {
    expect(nodes.filter(isVisible)).toHaveLength(3)
  })

  test("touche au centre", () => {
    expect(nodes.filter((node) => hasLabel(node, /^Reminder/)).map(centerOf)).toEqual([{ x: 540, y: 150 }])
  })
})

describe("clavier d'Android", () => {
  test("son bord supérieur quand il est affiché", () => {
    const line = "InsetsSource id=2a30003 type=ime frame=[0,1517][1080,2400] visible=true flags=[]"
    expect(keyboardTop(`    ${line}\n`)).toBe(1517)
    expect(keyboardTop("InsetsSource: {3 mType=ime mFrame=[0,1500][1080,2400] mVisible=true mFlags=[]}")).toBe(1500)
  })

  test("rien quand il est masqué, même si une autre barre est visible", () => {
    const windows = `InsetsSource id=3 type=ime frame=[0,1517][1080,2400] visible=false flags=[]
InsetsSource id=4 type=navigationBars frame=[0,2300][1080,2400] visible=true flags=[]`
    expect(keyboardTop(windows)).toBeNull()
    expect(keyboardTop("InsetsSource id=3 type=ime frame=[0,0][0,0] visible=true flags=[]")).toBeNull()
  })
})

test("protège une adresse du shell de l'appareil", () => {
  expect(quoteForShell("tickleaf://link?v=1&k=L'A")).toBe(`'tickleaf://link?v=1&k=L'\\''A'`)
})
