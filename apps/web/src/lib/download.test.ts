import { afterEach, describe, expect, test } from "bun:test"
import { downloadBlob, downloadNewFile } from "./download"
import { restoreWindow, runOn } from "./test-support/tauri-window"

afterEach(restoreWindow)

describe("enregistrement sur iPhone", () => {
  for (const save of [downloadBlob, downloadNewFile]) {
    test(`${save.name} passe par la feuille de partage`, async () => {
      const contents: unknown[] = []
      runOn("ios", (command, content) => {
        expect(command).toBe("plugin:ios-native|share_file")
        contents.push(content)
        return true
      })
      expect(await save(new Blob(["a;b"]), "tâches.csv")).toEqual({ path: null, cancelled: false })
      expect(contents).toEqual([new TextEncoder().encode("a;b")])
    })

    test(`${save.name} signale un partage abandonné`, async () => {
      runOn("ios", () => false)
      expect(await save(new Blob(["a"]), "a.txt")).toEqual({ path: null, cancelled: true })
    })
  }
})
