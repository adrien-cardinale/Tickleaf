import { describe, expect, test } from "bun:test"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { LANGUAGES } from "@tickleaf/core"

const APPLE_TEXTS = join(import.meta.dir, "../../../../desktop/src-tauri/gen/apple/tickleaf-desktop_iOS")
const INFO_PLIST = join(import.meta.dir, "../../../../desktop/src-tauri/Info.ios.plist")
const LINE = /^"(\w+)" = "[^"]+";$/

const permissions = [...readFileSync(INFO_PLIST, "utf8").matchAll(/<key>(NS\w+UsageDescription)<\/key>/g)].map(
  ([, key]) => key,
)

function explainedBy(language: string): (string | undefined)[] {
  const lines = readFileSync(join(APPLE_TEXTS, `${language}.lproj/InfoPlist.strings`), "utf8")
    .trimEnd()
    .split("\n")
  return lines.map((line) => LINE.exec(line)?.[1])
}

describe("textes d’autorisation d’iOS", () => {
  test("un dossier par langue de l’app, sans quoi iOS ne la propose pas", () => {
    const folders = readdirSync(APPLE_TEXTS).filter((name) => name.endsWith(".lproj"))
    expect(folders.sort()).toEqual(LANGUAGES.map((language) => `${language}.lproj`).sort())
  })

  test.each([...LANGUAGES])("%s explique chaque autorisation demandée", (language) => {
    expect(explainedBy(language).sort()).toEqual([...permissions].sort())
  })
})
