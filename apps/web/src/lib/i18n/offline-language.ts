// Shared with public/language-cache.js, which keeps the texts of this language available offline.
const LANGUAGE_CACHE = "tickleaf-languages"
const CHOSEN_LANGUAGE_ENTRY = "chosen-language"

export async function rememberLanguageOffline(language: string): Promise<void> {
  if (!("serviceWorker" in navigator) || !("caches" in globalThis)) return
  const cache = await caches.open(LANGUAGE_CACHE)
  await cache.put(`${import.meta.env.BASE_URL}${CHOSEN_LANGUAGE_ENTRY}`, new Response(language))
}
