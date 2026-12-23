import { describe, expect, test } from "bun:test"
import { shortcutKey } from "./shortcut-key"

describe("shortcutKey", () => {
  test("garde la touche d’un clavier latin, même déplacée", () => {
    expect(shortcutKey({ key: "a", code: "KeyQ", shiftKey: false })).toBe("a")
    expect(shortcutKey({ key: "ArrowDown", code: "ArrowDown", shiftKey: false })).toBe("ArrowDown")
  })

  test("retrouve la lettre latine d’un clavier arabe, cyrillique ou grec", () => {
    expect(shortcutKey({ key: "ت", code: "KeyJ", shiftKey: false })).toBe("j")
    expect(shortcutKey({ key: "п", code: "KeyG", shiftKey: false })).toBe("g")
    expect(shortcutKey({ key: "Κ", code: "KeyK", shiftKey: true })).toBe("K")
    expect(shortcutKey({ key: "؟", code: "Slash", shiftKey: true })).toBe("?")
  })
})
