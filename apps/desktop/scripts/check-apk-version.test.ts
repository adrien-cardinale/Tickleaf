import { describe, expect, test } from "bun:test"
import { expectedVersion, parseBadging } from "./check-apk-version"

describe("version de l’APK", () => {
  test("lit la description d’aapt2", () => {
    const badging =
      "package: name='ch.tickleaf.app' versionCode='9001' versionName='0.9.1' compileSdkVersion='37'\nminSdk"
    expect(parseBadging(badging)).toEqual({ name: "0.9.1", code: 9001 })
  })

  test("refuse une description sans version", () => {
    expect(() => parseBadging("package: name='ch.tickleaf.app'")).toThrow()
  })

  test("le code augmente à chaque version, et dépasse le 1 des versions 0.9.1 et précédentes", () => {
    const codes = ["0.9.1", "0.9.2", "0.10.0", "0.10.1", "1.0.0", "1.2.3"].map(
      (version) => expectedVersion(version).code,
    )
    expect(codes).toEqual([9001, 9002, 10_000, 10_001, 1_000_000, 1_002_003])
    expect(expectedVersion("0.10.0-rc.1")).toEqual({ name: "0.10.0-rc.1", code: 10_000 })
  })

  test("refuse un numéro incomplet", () => {
    expect(() => expectedVersion("1.0")).toThrow()
  })
})
