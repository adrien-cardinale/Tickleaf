import { describe, expect, test } from "bun:test"
import { linkFromText, linkTitle, safeUrl } from "./safe-link"

describe("liens des tâches", () => {
  test("accepte le web et les apps connues", () => {
    expect(safeUrl("https://site.ch/page?q=1#a")).toBe("https://site.ch/page?q=1#a")
    expect(safeUrl(" http://site.ch ")).toBe("http://site.ch/")
    expect(safeUrl("mailto:equipe@example.org")).toBe("mailto:equipe@example.org")
    expect(safeUrl("ms-outlook://emails/1")).toBe("ms-outlook://emails/1")
  })

  test("refuse ce qui exécute du code, lit un fichier ou lance une app inconnue", () => {
    for (const url of [
      "javascript:alert(1)",
      "JaVaScRiPt:alert(1)",
      "java\nscript:alert(1)",
      "\u0001javascript:alert(1)",
      " javascript://site.ch/%0aalert(1)",
      "data:text/html,<script>alert(1)</script>",
      "vbscript:msgbox(1)",
      "blob:https://site.ch/1",
      "file:///etc/passwd",
      "ms-msdt:/id",
      "search-ms:query=x",
      "//site.ch",
      "pas un lien",
      "",
    ]) {
      expect({ url, safe: safeUrl(url) }).toEqual({ url, safe: null })
    }
  })

  test("complète une adresse sans protocole", () => {
    expect(linkFromText("site.ch/page")?.url).toBe("https://site.ch/page")
    expect(linkFromText("www.site.ch")?.url).toBe("https://www.site.ch/")
    expect(linkFromText("lait")).toBeNull()
    expect(linkFromText("javascript:alert(1)")).toBeNull()
  })

  test("nomme un lien sans titre d’après son site", () => {
    expect(linkTitle({ url: "https://www.site.ch/page", title: " ", app: "" })).toBe("site.ch")
    expect(linkTitle({ url: "https://site.ch", title: "Devis", app: "Outlook" })).toBe("Devis")
    expect(linkTitle({ url: "mailto:equipe@example.org", title: "", app: "" })).toBe("mailto:equipe@example.org")
  })
})
