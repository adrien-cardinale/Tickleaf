import { describe, expect, test } from "bun:test"
import { numberedName, safeFileName } from "./file-name"
import { canPreview, createImagePreview, imageTypeOf } from "./image-preview"

const text = (value: string) => new TextEncoder().encode(value)
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0])

describe("nom d'un fichier enregistré", () => {
  test("garde un nom ordinaire", () => {
    expect(safeFileName("Été à Genève (2).pdf")).toBe("Été à Genève (2).pdf")
  })

  test("ne sort jamais du dossier", () => {
    for (const name of ["../../etc/passwd", "..\\..\\x.exe", "/abs", "C:\\x"]) {
      expect(safeFileName(name)).not.toMatch(/[\\/:]|^\./)
    }
  })

  test("retire ce qui cache la vraie extension", () => {
    expect(safeFileName("annexe\u202efdp.exe")).toBe("annexe_fdp.exe")
    expect(safeFileName("a\u0000b\n.txt")).toBe("a_b_.txt")
  })

  test("évite les noms vides, réservés et trop longs", () => {
    expect(safeFileName(" .. ")).not.toBe("")
    expect(safeFileName("CON.txt")).toBe("_CON.txt")
    const long = safeFileName(`${"a".repeat(400)}.pdf`)
    expect(long).toHaveLength(120)
    expect(long).toEndWith(".pdf")
  })

  test("numérote avant l'extension", () => {
    expect(numberedName("a.pdf", 0)).toBe("a.pdf")
    expect(numberedName("a.pdf", 2)).toBe("a (2).pdf")
    expect(numberedName("sans", 1)).toBe("sans (1)")
  })
})

describe("aperçu d'image", () => {
  test("reconnaît le type dans le contenu", () => {
    expect(imageTypeOf(PNG)).toBe("image/png")
    expect(imageTypeOf(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg")
    expect(imageTypeOf(text("GIF89a..."))).toBe("image/gif")
    expect(imageTypeOf(text("RIFF0000WEBPVP8 "))).toBe("image/webp")
    expect(imageTypeOf(text("0000ftypavif"))).toBe("image/avif")
  })

  test("n'affiche jamais un SVG ou une page, quel que soit le type annoncé", () => {
    for (const content of ["<svg xmlns='http://www.w3.org/2000/svg'/>", "<!doctype html><script>1</script>", ""]) {
      expect(createImagePreview(text(content))).toBeNull()
    }
    expect(canPreview({ contentType: "image/svg+xml" })).toBe(false)
    expect(canPreview({ contentType: "text/html" })).toBe(false)
  })

  test("donne le type lu au navigateur", async () => {
    const preview = createImagePreview(PNG)
    if (!preview) throw new Error("aperçu absent")
    const response = await fetch(preview.url)
    expect(response.headers.get("Content-Type")).toBe("image/png")
    preview.release()
  })
})
