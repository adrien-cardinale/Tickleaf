import { mkdirSync, writeFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import sharp from "sharp"

const BRAND = "#c8f169"
const ON_BRAND = "#15171c"
const FAVICON_GLYPH_RATIO = 0.56
const LEAF_PATHS = ["M4.5 19.5C4.5 10.5 10 4.5 19.5 4.5c0 9.5-6 15-15 15z", "M9 12.5l2.2 2.2 4.3-4.6"]

const publicDir = fileURLToPath(new URL("../public/", import.meta.url))
const iconsDir = fileURLToPath(new URL("../public/icons/", import.meta.url))
const iosIcon = fileURLToPath(
  new URL("../../desktop/src-tauri/gen/apple/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png", import.meta.url),
)
const siteFavicon = fileURLToPath(new URL("../../../site/favicon.svg", import.meta.url))
const desktopIcon = fileURLToPath(new URL("../../desktop/src-tauri/icons/icon.png", import.meta.url))

type IconSpec = { file: string; size: number; glyphRatio: number }

const PNG_ICONS: readonly IconSpec[] = [
  { file: "icon-192.png", size: 192, glyphRatio: 0.72 },
  { file: "icon-512.png", size: 512, glyphRatio: 0.72 },
  { file: "icon-maskable-512.png", size: 512, glyphRatio: 0.56 },
  { file: "apple-touch-icon.png", size: 180, glyphRatio: 0.66 },
]

const DESKTOP_ICON: IconSpec = { file: "icon.png", size: 1024, glyphRatio: 0.66 }

function glyph(stroke: string): string {
  const paths = LEAF_PATHS.map((d) => `<path d="${d}"/>`).join("")
  return `<g fill="none" stroke="${stroke}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${paths}</g>`
}

function iconSvg({ size, glyphRatio }: IconSpec): string {
  const scale = (size * glyphRatio) / 24
  const offset = (size - size * glyphRatio) / 2
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">`,
    `<rect width="${size}" height="${size}" fill="${BRAND}"/>`,
    `<g transform="translate(${offset} ${offset}) scale(${scale})">${glyph(ON_BRAND)}</g>`,
    "</svg>",
  ].join("")
}

function faviconSvg(): string {
  const offset = (24 - 24 * FAVICON_GLYPH_RATIO) / 2
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">',
    "<title>Tickleaf</title>",
    `<circle cx="12" cy="12" r="12" fill="${BRAND}"/>`,
    `<g transform="translate(${offset} ${offset}) scale(${FAVICON_GLYPH_RATIO})">${glyph(ON_BRAND)}</g>`,
    "</svg>",
    "",
  ].join("")
}

mkdirSync(iconsDir, { recursive: true })
for (const spec of PNG_ICONS) {
  await sharp(Buffer.from(iconSvg(spec)))
    .png()
    .toFile(`${iconsDir}${spec.file}`)
}
writeFileSync(`${publicDir}favicon.svg`, faviconSvg())
writeFileSync(siteFavicon, faviconSvg())
await sharp(Buffer.from(iconSvg(DESKTOP_ICON)))
  .png()
  .toFile(desktopIcon)
// The App Store refuses an icon with an alpha channel.
await sharp(Buffer.from(iconSvg(DESKTOP_ICON)))
  .removeAlpha()
  .png()
  .toFile(iosIcon)
console.log(
  `${PNG_ICONS.length} icônes PNG et favicon.svg écrits dans ${publicDir}, icône desktop dans ${desktopIcon}, icône iOS dans ${iosIcon}`,
)
