const LINES = ["4 œufs", "200 g de farine", "150 g de sucre", "1 yaourt", "35 minutes à 180 °C"]

function toBase64(bytes: Uint8Array): string {
  return btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""))
}

/** The picture that Léa has attached to the birthday cake. */
export async function drawRecipe(): Promise<{ contentBytes: string; size: number }> {
  const canvas = document.createElement("canvas")
  canvas.width = 720
  canvas.height = 540
  const pen = canvas.getContext("2d")
  if (!pen) throw new Error("No canvas")
  pen.fillStyle = "#c8f169"
  pen.fillRect(0, 0, 720, 540)
  pen.fillStyle = "#15171c"
  pen.font = "700 46px system-ui, sans-serif"
  pen.fillText("Gâteau d’anniversaire", 56, 104)
  pen.font = "32px system-ui, sans-serif"
  LINES.forEach((line, index) => {
    pen.fillText(line, 56, 190 + index * 62)
  })
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"))
  if (!blob) throw new Error("No picture")
  const bytes = new Uint8Array(await blob.arrayBuffer())
  return { contentBytes: toBase64(bytes), size: bytes.length }
}
