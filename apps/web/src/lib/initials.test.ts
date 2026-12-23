import { expect, test } from "bun:test"
import { initials } from "./initials"

test("réduit un nom à ses initiales", () => {
  expect(initials("Léa Martin")).toBe("LM")
  expect(initials("léa")).toBe("L")
  expect(initials("Jean-Paul de la Tour")).toBe("JT")
  expect(initials("  Élise  (maman) ")).toBe("É")
  expect(initials("🐝")).toBe("🐝")
  expect(initials("")).toBe("?")
})
