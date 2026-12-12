import type { Language } from "@tickleaf/core"
import { getLocalDatabase } from "@/lib/local-db/current-database"
import { saveLanguage } from "./locale"

export async function switchLanguage(language: Language): Promise<void> {
  saveLanguage(language)
  await getLocalDatabase().flush()
  window.location.reload()
}
