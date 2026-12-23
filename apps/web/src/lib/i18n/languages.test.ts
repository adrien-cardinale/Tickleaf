import { describe, expect, test } from "bun:test"
import { LANGUAGES, type Language } from "@tickleaf/core"
import { isRightToLeft, matchLanguage } from "./languages"
import { firstDayOfWeek, formatTag } from "./region"

const matched = (...tags: string[]) => matchLanguage(tags, LANGUAGES)

describe("choix de la langue d’après l’appareil", () => {
  test("prend la première langue connue de la liste", () => {
    expect(matched("de-CH", "fr-CH")).toBe("de")
    expect(matched("sw-KE", "it-IT", "en-US")).toBe("it")
    expect(matched("sw-KE")).toBe("en")
    expect(matched()).toBe("en")
  })

  test("distingue les variantes du portugais et du chinois", () => {
    expect(matched("pt")).toBe("pt-BR")
    expect(matched("pt-BR")).toBe("pt-BR")
    expect(matched("pt-AO")).toBe("pt-PT")
    expect(matched("zh")).toBe("zh-Hans")
    expect(matched("zh-SG")).toBe("zh-Hans")
    expect(matched("zh-HK")).toBe("zh-Hant")
    expect(matched("zh-Hant-TW")).toBe("zh-Hant")
    expect(matched("zh-Hans-HK")).toBe("zh-Hans")
  })

  test("reconnaît les anciens codes et les variantes proches", () => {
    expect(matched("iw-IL")).toBe("he")
    expect(matched("in")).toBe("id")
    expect(matched("nn-NO")).toBe("nb")
    expect(matched("de_AT")).toBe("de")
  })

  test("prend l’autre portugais plutôt que l’anglais", () => {
    const available: readonly Language[] = ["en", "pt-BR"]
    expect(matchLanguage(["pt-PT"], available)).toBe("pt-BR")
    expect(matchLanguage(["zh-TW"], ["en", "zh-Hans"])).toBe("en")
  })

  test("connaît les langues écrites de droite à gauche", () => {
    expect(LANGUAGES.filter(isRightToLeft)).toEqual(["ar", "fa", "he", "ur"])
  })
})

describe("région des formats", () => {
  test("garde la région de l’appareil", () => {
    expect(formatTag("de", ["de-AT", "en"])).toBe("de-AT")
    expect(formatTag("en", ["fr-CH", "fr", "en-US", "en"])).toBe("en-CH")
    expect(formatTag("en", ["en-US"])).toBe("en-US")
  })

  test("ne tire rien d’un appareil réglé en anglais des États-Unis", () => {
    expect(formatTag("de", ["en-US"])).toBe("de")
    expect(formatTag("fr", ["en-US"])).toBe("fr-CH")
  })

  test("n’invente pas de région pour les variantes régionales", () => {
    expect(formatTag("pt-BR", ["fr-CH"])).toBe("pt-BR")
    expect(formatTag("pt-PT", ["pt-AO"])).toBe("pt-AO")
  })

  test("ignore une étiquette invalide", () => {
    expect(formatTag("de", ["C", "x_y_z"])).toBe("de")
  })

  test("donne le premier jour de la semaine", () => {
    expect(firstDayOfWeek("fr-CH")).toBe(1)
    expect(firstDayOfWeek("en-US")).toBe(0)
    expect(firstDayOfWeek("pt-BR")).toBe(0)
    expect(firstDayOfWeek("ar-EG")).toBe(6)
  })
})
