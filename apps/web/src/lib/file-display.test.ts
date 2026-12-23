import { describe, expect, test } from "bun:test"
import { fileSize, fileTypeName } from "./file-display"

const spaced = (text: string) => text.replace(/\s/gu, " ")

describe("description d’un fichier", () => {
  test("écrit la taille dans la bonne unité", () => {
    expect(spaced(fileSize(0))).toBe("0 ko")
    expect(spaced(fileSize(14))).toBe("1 ko")
    expect(spaced(fileSize(1500))).toBe("1,5 ko")
    expect(spaced(fileSize(25_000_000))).toBe("25 Mo")
  })

  test("nomme le type d’après l’extension", () => {
    expect(fileTypeName({ name: "devis.pdf", contentType: "" })).toBe("PDF")
    expect(fileTypeName({ name: "photo", contentType: "image/png" })).toBe("image/png")
    expect(fileTypeName({ name: "photo", contentType: "application/octet-stream" })).toBe("Fichier")
  })
})
