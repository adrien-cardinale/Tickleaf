// Imported by the generated service worker: keeps the texts of the chosen language available offline, and no others.
// The page writes its choice in the cache (src/lib/i18n/offline-language.ts); the build writes languages.json.
const LANGUAGE_CACHE = "tickleaf-languages"
const LANGUAGES_BEFORE_THE_CHOICE = ["fr", "en"]

const inScope = (path) => new URL(path, self.registration.scope).href
const chosenEntry = () => inScope("chosen-language")
const filesEntry = () => inScope("languages.json")

async function chosenLanguages(cache) {
  const chosen = await cache.match(chosenEntry())
  return chosen ? [await chosen.text()] : LANGUAGES_BEFORE_THE_CHOICE
}

async function neededFiles(cache) {
  const listed = await cache.match(filesEntry())
  if (!listed) return []
  const files = await listed.json()
  const languages = await chosenLanguages(cache)
  return languages.flatMap((language) => files[language] ?? []).map(inScope)
}

// The server answers a missing file with the page of the app: kept as a language, it would break every later start.
async function keepFile(cache, url, type) {
  const response = await fetch(url, { cache: "reload" })
  const found = response.headers.get("content-type") ?? ""
  if (!response.ok || !found.includes(type)) throw new Error(`${url}: ${response.status} ${found}`)
  await cache.put(url, response)
}

async function keepChosenLanguage() {
  const cache = await caches.open(LANGUAGE_CACHE)
  await keepFile(cache, filesEntry(), "json")
  const files = await neededFiles(cache)
  const missing = await Promise.all(files.map(async (file) => ((await cache.match(file)) ? [] : [file])))
  await Promise.all(missing.flat().map((file) => keepFile(cache, file, "javascript")))
}

async function dropOtherLanguages() {
  const cache = await caches.open(LANGUAGE_CACHE)
  const kept = new Set([chosenEntry(), filesEntry(), ...(await neededFiles(cache))])
  const requests = await cache.keys()
  await Promise.all(requests.filter(({ url }) => !kept.has(url)).map((request) => cache.delete(request)))
}

self.addEventListener("install", (event) => event.waitUntil(keepChosenLanguage()))
self.addEventListener("activate", (event) => event.waitUntil(dropOtherLanguages()))
