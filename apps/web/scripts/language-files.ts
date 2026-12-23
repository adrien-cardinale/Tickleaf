import type { HtmlTagDescriptor, Plugin, Rollup } from "vite"

export const LANGUAGE_FILE_PREFIX = "language-"

const LANGUAGE_MODULE = /\/lib\/i18n\/(?:translations\/)?(?<language>fr|en|(?<=translations\/)[\w-]+)\.ts$/
const APP_MODULE = /\/src\/app\.tsx$/

type Chunk = Pick<Rollup.OutputChunk, "facadeModuleId" | "fileName" | "imports" | "type">
type Bundle = Record<string, Chunk | { type: "asset" }>

function languageOf(moduleId: string | null | undefined): string | null {
  return moduleId?.match(LANGUAGE_MODULE)?.groups?.language ?? null
}

function chunksOf(bundle: Bundle): Chunk[] {
  return Object.values(bundle).filter((output): output is Chunk => output.type === "chunk")
}

/** Names the files of the languages, and lists for the service worker the ones each language needs. */
export function languageFiles(): Plugin {
  let incomplete: readonly string[] = []
  return {
    name: "language-files",
    apply: "build",
    config: () => ({
      build: {
        rollupOptions: {
          output: {
            chunkFileNames: ({ facadeModuleId }) => {
              const language = languageOf(facadeModuleId)
              return language === null
                ? "assets/[name]-[hash].js"
                : `assets/${LANGUAGE_FILE_PREFIX}${language}-[hash].js`
            },
          },
        },
      },
    }),
    configResolved(config) {
      incomplete = JSON.parse(String(config.define?.__INCOMPLETE_LANGUAGES__ ?? "[]"))
    },
    generateBundle(_, bundle) {
      const files = new Map<string, string>()
      for (const { facadeModuleId, fileName } of chunksOf(bundle)) {
        const language = languageOf(facadeModuleId)
        if (language !== null) files.set(language, fileName)
      }
      const english = files.get("en")
      const needed = [...files].map(([language, file]) => [
        language,
        incomplete.includes(language) && english !== undefined ? [file, english] : [file],
      ])
      this.emitFile({ type: "asset", fileName: "languages.json", source: JSON.stringify(Object.fromEntries(needed)) })
    },
  }
}

function withImports(fileName: string, bundle: Bundle, found = new Set<string>()): Set<string> {
  if (found.has(fileName)) return found
  found.add(fileName)
  const chunk = bundle[fileName]
  if (chunk?.type === "chunk") for (const imported of chunk.imports) withImports(imported, bundle, found)
  return found
}

/** The app is imported once the texts are there; its files are downloaded meanwhile. */
export function preloadApp(): Plugin {
  let base = "/"
  return {
    name: "preload-app",
    apply: "build",
    configResolved(config) {
      base = config.base
    },
    transformIndexHtml: {
      order: "post",
      handler(html, { bundle }) {
        if (!bundle) return
        const app = chunksOf(bundle).find(({ facadeModuleId }) => APP_MODULE.test(facadeModuleId ?? ""))
        if (!app) return
        return [...withImports(app.fileName, bundle)]
          .filter((fileName) => !html.includes(fileName))
          .map(
            (fileName): HtmlTagDescriptor => ({
              tag: "link",
              attrs: { rel: "modulepreload", crossorigin: true, href: `${base}${fileName}` },
              injectTo: "head",
            }),
          )
      },
    },
  }
}
