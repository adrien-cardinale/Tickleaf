import { describe, expect, test } from "bun:test"
import { displayBlob, fileDisplay, fileSize, fileTypeName } from "./file-display"

const spaced = (text: string) => text.replace(/\s/gu, " ")

describe("affichage des fichiers", () => {
  test("n’affiche jamais un type qui peut exécuter du code", () => {
    for (const contentType of [
      "text/html",
      "application/xhtml+xml",
      "text/xml",
      "application/javascript",
      "",
      "image/heic",
    ])
      expect({ contentType, display: fileDisplay({ contentType }) }).toEqual({ contentType, display: "none" })
    expect(displayBlob({ contentType: "text/html" }, new Uint8Array([1])).type).toBe("")
  })

  test("affiche les images, les PDF et le texte", () => {
    expect(fileDisplay({ contentType: "Image/PNG" })).toBe("image")
    expect(fileDisplay({ contentType: "image/svg+xml" })).toBe("image")
    expect(fileDisplay({ contentType: "application/pdf" })).toBe("document")
    expect(fileDisplay({ contentType: "text/plain; charset=utf-8" })).toBe("document")
  })

  test("écrit la taille dans la bonne unité", () => {
    expect(spaced(fileSize(0))).toBe("0 o")
    expect(spaced(fileSize(1500))).toBe("1,5 ko")
    expect(spaced(fileSize(25_000_000))).toBe("25 Mo")
  })

  test("nomme le type d’après l’extension", () => {
    expect(fileTypeName({ name: "devis.pdf", contentType: "" })).toBe("PDF")
    expect(fileTypeName({ name: "photo", contentType: "image/png" })).toBe("image/png")
    expect(fileTypeName({ name: "photo", contentType: "application/octet-stream" })).toBe("Fichier")
  })
})
