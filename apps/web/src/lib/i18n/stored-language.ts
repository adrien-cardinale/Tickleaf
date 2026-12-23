const LANGUAGE_KEY = "tickleaf.language"

export function storedLanguage(): string | null {
  try {
    return globalThis.localStorage?.getItem(LANGUAGE_KEY) ?? null
  } catch {
    return null
  }
}

export function saveLanguage(language: string): void {
  localStorage.setItem(LANGUAGE_KEY, language)
}
