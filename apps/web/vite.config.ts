import { copyFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import tailwindcss from "@tailwindcss/vite"
import { tanstackRouter } from "@tanstack/router-plugin/vite"
import react from "@vitejs/plugin-react"
import { defineConfig, type Plugin, runnerImport } from "vite"
import { VitePWA } from "vite-plugin-pwa"
// La version affichée est celle de la release, déclarée côté desktop (Tauri la lit dans Cargo.toml).
import desktopPackage from "../desktop/package.json" with { type: "json" }
import { LANGUAGE_FILE_PREFIX, languageFiles, preloadApp } from "./scripts/language-files.ts"

const DESKTOP_MODE = "desktop"
const STATIC_MODE = "static"
const API_PROXY = { "/api": "http://localhost:3000" }
const MOBILE_HMR_PORT = 5175
const THEME_COLOR = "#F3F4F1"
const MAX_PRECACHE_BYTES = 4 * 1024 * 1024

// GitHub Pages sert 404.html pour toute URL inconnue : une copie de index.html y fait démarrer la SPA.
function spaFallback(): Plugin {
  let outDir = ""
  return {
    name: "spa-fallback",
    apply: "build",
    configResolved(config) {
      outDir = join(config.root, config.build.outDir)
    },
    closeBundle() {
      copyFileSync(join(outDir, "index.html"), join(outDir, "404.html"))
    },
  }
}

async function incompleteLanguages(): Promise<readonly string[]> {
  const file = fileURLToPath(new URL("./src/lib/i18n/completeness.ts", import.meta.url))
  const { module } = await runnerImport<typeof import("./src/lib/i18n/completeness.ts")>(file)
  return module.incompleteLanguages
}

export default defineConfig(async ({ mode }) => {
  const desktop = mode === DESKTOP_MODE
  const staticSite = mode === STATIC_MODE
  const mobileHost = process.env.TAURI_DEV_HOST
  const base = staticSite ? (process.env.BASE_PATH ?? "/") : "/"
  return {
    base,
    define: {
      __APP_VERSION__: JSON.stringify(desktopPackage.version),
      __INCOMPLETE_LANGUAGES__: JSON.stringify(await incompleteLanguages()),
    },
    plugins: [
      tanstackRouter({ target: "react", autoCodeSplitting: true }),
      react(),
      tailwindcss(),
      VitePWA({
        disable: desktop,
        registerType: "autoUpdate",
        injectRegister: "auto",
        includeAssets: ["favicon.svg", "icons/apple-touch-icon.png"],
        manifest: {
          name: "Tickleaf",
          short_name: "Tickleaf",
          description: "Tasks on your device, without an account or a server.",
          lang: "en",
          display: "standalone",
          start_url: base,
          scope: base,
          theme_color: THEME_COLOR,
          background_color: THEME_COLOR,
          icons: [
            { src: "icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
            { src: "icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
            { src: "icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
          ],
        },
        workbox: {
          globPatterns: ["**/*.{js,css,html,svg,png,wasm,woff2}"],
          // Only the chosen language is kept offline, by language-cache.js.
          globIgnores: [`**/${LANGUAGE_FILE_PREFIX}*.js`, "language-cache.js"],
          importScripts: ["language-cache.js"],
          runtimeCaching: [
            {
              urlPattern: new RegExp(`/${LANGUAGE_FILE_PREFIX}[^/]+\\.js$`),
              handler: "CacheFirst",
              options: {
                cacheName: "tickleaf-languages",
                matchOptions: { ignoreVary: true },
                // Written as it is in the service worker: it can use nothing from this file.
                plugins: [
                  {
                    cacheWillUpdate: async ({ response }) =>
                      response.ok && response.headers.get("content-type")?.includes("javascript") ? response : null,
                  },
                ],
              },
            },
          ],
          maximumFileSizeToCacheInBytes: MAX_PRECACHE_BYTES,
          navigateFallback: "index.html",
          navigateFallbackDenylist: [/^\/api\//, /\/microsoft-signin\.html$/],
          cleanupOutdatedCaches: true,
        },
      }),
      languageFiles(),
      preloadApp(),
      staticSite && spaFallback(),
    ],
    resolve: {
      alias: {
        "@": fileURLToPath(new URL("./src", import.meta.url)),
      },
    },
    server: {
      host: mobileHost || true,
      proxy: desktop ? {} : API_PROXY,
      strictPort: desktop,
      hmr: mobileHost ? { protocol: "ws", host: mobileHost, port: MOBILE_HMR_PORT } : undefined,
    },
    preview: {
      host: true,
    },
    build: {
      target: "es2022",
    },
  }
})
