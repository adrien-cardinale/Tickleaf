import type { Language } from "@tickleaf/core"
import { getLocalDatabase } from "@/lib/local-db/current-database"
import { loadDictionary } from "./load-dictionary"
import { saveLanguage } from "./stored-language"

/** The texts are downloaded before the choice is saved, so that an offline device keeps a working language. */
export async function switchLanguage(language: Language): Promise<void> {
  await loadDictionary(language)
  saveLanguage(language)
  await getLocalDatabase().flush()
  window.location.reload()
}
