import { locale } from "@tauri-apps/plugin-os"
import { isTauri } from "@/lib/runtime"

export function browserTags(): readonly string[] {
  const { languages, language } = globalThis.navigator ?? {}
  if (languages !== undefined && languages.length > 0) return languages
  return typeof language === "string" ? [language] : []
}

/** The web view of a native app may only know the languages of the package: the system is asked first. */
export async function deviceTags(): Promise<readonly string[]> {
  if (!isTauri()) return browserTags()
  const system = await locale().catch(() => null)
  return system === null ? browserTags() : [...new Set([system, ...browserTags()])]
}
