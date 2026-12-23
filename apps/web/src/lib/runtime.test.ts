import { afterEach, describe, expect, test } from "bun:test"
import { isAndroid, isDesktopApp, isIos, isMobileApp, runtimeKind } from "./runtime"
import { restoreWindow, runOn } from "./test-support/tauri-window"

afterEach(restoreWindow)

describe("environnement d’exécution", () => {
  test("un navigateur n’est aucune application", () => {
    runOn(null)
    expect(runtimeKind()).toBe("web")
    expect([isAndroid(), isIos(), isMobileApp(), isDesktopApp()]).toEqual([false, false, false, false])
  })

  test("un iPhone n’est pas un ordinateur", () => {
    runOn("ios")
    expect(runtimeKind()).toBe("ios")
    expect([isAndroid(), isIos(), isMobileApp(), isDesktopApp()]).toEqual([false, true, true, false])
  })

  test("Android est une application mobile", () => {
    runOn("android")
    expect(runtimeKind()).toBe("android")
    expect([isAndroid(), isIos(), isMobileApp(), isDesktopApp()]).toEqual([true, false, true, false])
  })

  test("Windows, macOS et Linux sont des ordinateurs", () => {
    for (const system of ["windows", "macos", "linux"]) {
      runOn(system)
      expect(runtimeKind()).toBe("desktop")
      expect([isMobileApp(), isDesktopApp()]).toEqual([false, true])
    }
  })
})
