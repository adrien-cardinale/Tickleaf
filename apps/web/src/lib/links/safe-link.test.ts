import { describe, expect, test } from "bun:test"
import { disguisedHost, linkFromText, linkTitle, safeUrl } from "./safe-link"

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

  const hostBeside = (title: string, url = "https://www.pirate.example/connexion", app = "") =>
    disguisedHost({ url, title, app })

  test("montre le vrai site quand le titre se fait passer pour un autre", () => {
    for (const title of [
      "https://ubs.com/login",
      "Facture : ubs.com",
      "www.ubs.com",
      "UBS.com/pirate.example",
      "ubs\u200b.com",
      "ubs．com",
      "\u202emoc.sbu",
      "https://pirate.example@ubs.com",
      "https://ubs.com@pirate.example",
      "contact@ubs.com",
      "http://localhost",
      "(ubs.com)",
      "pirate.example ou ubs.com",
    ]) {
      expect({ title, host: hostBeside(title) }).toEqual({ title, host: "pirate.example" })
    }
    expect(hostBeside("Devis", undefined, "ubs.com")).toBe("pirate.example")
    expect(hostBeside("info@ubs.com", "mailto:info@pirate.example?subject=a")).toBe("pirate.example")
    expect(hostBeside("ubѕ.com", "https://ubs.com")).toBe("ubs.com")
  })

  test("ne montre rien pour un titre honnête ou sans adresse", () => {
    for (const title of [
      "",
      "Devis",
      "Devis.pdf",
      "Version 1.2.3, voir p. 4",
      "pirate.example",
      "https://pirate.example/a.b/c?d=ubs.com",
      "docs.pirate.example",
      "info@pirate.example",
      "Appeler M. Dupont à 14.30",
      "Prix...ou pas",
    ]) {
      expect({ title, host: hostBeside(title) }).toEqual({ title, host: null })
    }
    expect(hostBeside("site.ch", "https://aide.site.ch/a")).toBeNull()
    expect(hostBeside("zürich.ch", "https://zürich.ch/")).toBeNull()
    expect(hostBeside("ubs.com", "obsidian://open?vault=a")).toBeNull()
  })

  test("coupe un long site par son début : la fin dit à qui il est", () => {
    const host = hostBeside("ubs.com", `https://ubs.com.${"a".repeat(40)}.pirate.example`)
    expect(host).toStartWith("…")
    expect(host).toEndWith(".pirate.example")
    expect(host?.length).toBeLessThan(40)
  })
})
