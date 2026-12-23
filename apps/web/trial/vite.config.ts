import { fileURLToPath } from "node:url"
import tailwindcss from "@tailwindcss/vite"
import { tanstackRouter } from "@tanstack/router-plugin/vite"
import react from "@vitejs/plugin-react"
import { defineConfig, type Plugin } from "vite"
import { VitePWA } from "vite-plugin-pwa"
import desktopPackage from "../../desktop/package.json" with { type: "json" }
import { RELAY_ORIGIN } from "./shared/world.ts"

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url))
const APP = here("../src")

/**
 * The only text of the app that changes: its routes start at / wherever its files are, a frame cannot reload an address
 * that is only a route, the invitations carry the address of a relay rather than the one of this page, and the page does not name the owner of
 * the repository.
 */
function appInFrame(): Plugin {
  return {
    name: "app-in-frame",
    enforce: "pre",
    transform(code, id) {
      if (!id.startsWith(APP) || !/location\.(?:reload|origin)|BASE_URL|[\w-]+\/Tickleaf\b/.test(code)) return
      return code
        .replaceAll(/(?<=["'`/])[\w-]+\/Tickleaf\b/g, "example/Tickleaf")
        .replaceAll("import.meta.env.BASE_URL", '"/"')
        .replaceAll("window.location.reload()", "window.restartPhone()")
        .replaceAll(/(?<![\w.])(?:window\.)?location\.origin\b/g, JSON.stringify(RELAY_ORIGIN))
    },
  }
}

/** Few files, with the same names at each build: a new version of the page is sent by hand. */
const FILES = {
  entryFileNames: "assets/[name].js",
  chunkFileNames: "assets/[name].js",
  assetFileNames: "assets/[name][extname]",
  // The app reads its texts while its modules start: large files must not change that order.
  strictExecutionOrder: true,
  codeSplitting: {
    groups: [
      { name: "french", test: /i18n\/fr\.ts$/, priority: 4 },
      { name: "english", test: /i18n\/en\.ts$/, priority: 4 },
      { name: "relay", test: /apps\/server\/|trial\/node\/|node_modules\/hono\//, priority: 3 },
      { name: "shared", minShareCount: 2, test: /./, priority: 2 },
      { name: "app", test: /apps\/web\/(?:src|trial\/phone)\/|packages\/|node_modules\//, priority: 1 },
    ],
  },
}

export default defineConfig({
  root: here("."),
  // The files are wherever the page is published.
  base: "./",
  define: {
    __APP_VERSION__: JSON.stringify(desktopPackage.version),
    __INCOMPLETE_LANGUAGES__: "[]",
    "import.meta.env.VITE_MICROSOFT_CLIENT_ID": JSON.stringify("sample"),
  },
  plugins: [
    appInFrame(),
    tanstackRouter({
      target: "react",
      routesDirectory: here("../src/routes"),
      generatedRouteTree: here("../src/routeTree.gen.ts"),
      enableRouteGeneration: false,
      autoCodeSplitting: false,
    }),
    react(),
    tailwindcss(),
    VitePWA({ disable: true }),
  ],
  resolve: {
    alias: {
      "./translations": here("./shared/translations.ts"),
      "@": APP,
      "bun:sqlite": here("./node/bun-sqlite.ts"),
      "node:fs": here("./node/files.ts"),
      "node:path": here("./node/files.ts"),
      "node:net": here("./node/connection.ts"),
      "hono/bun": here("./node/connection.ts"),
    },
  },
  build: {
    target: "es2022",
    outDir: here("./dist"),
    emptyOutDir: true,
    rollupOptions: { input: { index: here("./index.html"), phone: here("./phone.html") }, output: FILES },
  },
})
