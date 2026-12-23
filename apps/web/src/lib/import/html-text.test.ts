import { describe, expect, test } from "bun:test"
import { decodeEntities, htmlToText } from "./html-text"

const textOf = (html: string) => htmlToText(html).text

describe("htmlToText", () => {
  test("garde les lignes et les lignes vides d'une note Outlook", () => {
    const html =
      "<!DOCTYPE html><html>\r\n<head><title>x</title><style>p {margin:0}</style></head>\r\n<body>\r\n<div>Lait</div>\r\n<div><br></div><div>Œufs &amp; beurre</div><p>&nbsp;</p><p>Fin</p>\r\n</body></html>"
    expect(textOf(html)).toBe("Lait\n\nŒufs & beurre\n\nFin")
  })

  test("rejoint les mots d'une même ligne sans inventer d'espace", () => {
    expect(textOf("<p>Un <b>grand</b>\n  sac<i>s</i> , vite</p>")).toBe("Un grand sacs , vite")
  })

  test("br fait un retour à la ligne, même en fin de bloc", () => {
    expect(textOf("a<br>b<br/><br />c<div>d<br></div><div>e</div>")).toBe("a\nb\n\nc\nd\ne")
  })

  test("écrit les listes, imbriquées et numérotées", () => {
    const html = "<ul><li>Pain</li><li> <p>Lait</p><ol><li>demi</li><li>entier</li></ol></li></ul><p>Merci</p>"
    expect(textOf(html)).toBe("- Pain\n- Lait\n  1. demi\n  2. entier\nMerci")
  })

  test("garde l'adresse des liens sans la répéter", () => {
    expect(textOf('<a href="https://a.ch/x?b=1&amp;c=2">Recette</a>')).toBe("Recette (https://a.ch/x?b=1&c=2)")
    expect(textOf('Voir <a href="https://a.ch/">a.ch</a> et <a href=https://b.ch></a>')).toBe(
      "Voir a.ch et https://b.ch",
    )
  })

  test("respecte les espaces d'un bloc préformaté", () => {
    expect(textOf("<pre>a\n  b</pre>c")).toBe("a\n  b\nc")
  })

  test("dit ce que le texte simple ne peut pas montrer", () => {
    expect(htmlToText('<p><b>x</b><img src="cid:1" alt="plan"><img src="y"></p>').lost).toEqual({
      formatting: true,
      images: 2,
      table: false,
    })
    expect(htmlToText("<table><tr><td>a</td><td>b</td></tr><tr><td>c</td></tr></table>")).toEqual({
      text: "a b\nc",
      lost: { formatting: false, images: 0, table: true },
    })
    expect(htmlToText("<div>simple</div>").lost).toEqual({ formatting: false, images: 0, table: false })
  })

  test("laisse les chevrons et les entités inconnues qui sont du texte", () => {
    expect(textOf("3 < 4 &amp;&amp; 5 > 2 &inconnue; R&D")).toBe("3 < 4 && 5 > 2 &inconnue; R&D")
    expect(decodeEntities("&eacute;&#233;&#xE9;&#x1F600;&#0;&euro;")).toBe("ééé😀&#0;€")
  })

  test("supporte une note longue et mal formée", () => {
    const long = `${"<div>é".repeat(20_000)}<a href="x`
    expect(textOf(long).split("\n")).toHaveLength(20_000)
  })
})
