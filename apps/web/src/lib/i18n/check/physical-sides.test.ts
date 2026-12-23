import { describe, expect, test } from "bun:test"
import { Glob } from "bun"
import { physicalSides } from "./physical-sides"

const SOURCES = `${import.meta.dir}/../../..`
const foundIn = (source: string) => physicalSides(source).map(({ found }) => found)

describe("côtés physiques", () => {
  test("trouve les classes qui nomment la gauche ou la droite", () => {
    expect(foundIn('"flex pl-2 md:-mr-1 left-0 text-left border-l rounded-tr-lg"').sort()).toEqual([
      "-mr-1",
      "border-l",
      "left-0",
      "pl-2",
      "rounded-tr-lg",
      "text-left",
    ])
    expect(foundIn('"slide-in-from-left-4"')).toEqual(["slide-in-from-left-4"])
  })

  test("accepte les côtés logiques, le centrage et ce qui est expliqué", () => {
    expect(foundIn('"ps-2 me-1 start-0 text-start border-s left-1/2 left-[50%] rounded-lg border-red"')).toEqual([])
    expect(foundIn('"data-[side=left]:slide-in-from-right-2"')).toEqual([])
    expect(foundIn('// Physical side: the map does not mirror.\n"left-0"')).toEqual([])
  })

  // An Arabic, Hebrew, Persian or Urdu interface is mirrored: see TRANSLATING.md, "Right-to-left languages".
  test("aucun composant ne nomme la gauche ou la droite", async () => {
    const problems: string[] = []
    for await (const file of new Glob("{components,routes}/**/*.tsx").scan(SOURCES)) {
      const source = await Bun.file(`${SOURCES}/${file}`).text()
      problems.push(...physicalSides(source).map(({ line, found }) => `${file}:${line} ${found}`))
    }
    expect(problems).toEqual([])
  })
})
