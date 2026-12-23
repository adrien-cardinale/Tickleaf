import { readdirSync, writeFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { isLanguage } from "@tickleaf/core"

const folder = fileURLToPath(new URL("../src/lib/i18n/translations/", import.meta.url))
const registry = fileURLToPath(new URL("../src/lib/i18n/translations.ts", import.meta.url))

const languages = readdirSync(folder)
  .filter((file) => file.endsWith(".ts"))
  .map((file) => file.slice(0, -".ts".length))
  .sort()

const unknown = languages.filter((language) => !isLanguage(language))
if (unknown.length > 0) throw new Error(`Not in LANGUAGES (packages/core/src/types.ts): ${unknown.join(", ")}`)

const entries = languages.map((language) => {
  const key = /^\w+$/.test(language) ? language : JSON.stringify(language)
  return `  ${key}: () => import("./translations/${language}"),\n`
})

writeFileSync(
  registry,
  `// Written by \`bun run i18n:register\` from the files of ./translations. Do not edit.
import type { Language } from "@tickleaf/core"
import type { Translation } from "./dictionary"

type Load = () => Promise<{ translation: Translation }>

export const TRANSLATIONS: Partial<Record<Language, Load>> = {
${entries.join("")}}
`,
)
console.log(`Registered: ${languages.join(", ")}`)
