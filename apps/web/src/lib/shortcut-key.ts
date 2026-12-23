type PressedKey = Pick<KeyboardEvent, "key" | "code" | "shiftKey">

const LETTER_CODE = /^Key([A-Z])$/
const BEYOND_ASCII = /[^ -~]/

/** The Latin key of a shortcut: on an Arabic, Cyrillic or Greek layout, the letter printed at the same place. */
export function shortcutKey({ key, code, shiftKey }: PressedKey): string {
  if (!BEYOND_ASCII.test(key)) return key
  if (code === "Slash") return shiftKey ? "?" : "/"
  const letter = LETTER_CODE.exec(code)?.[1]
  if (letter === undefined) return key
  return shiftKey ? letter : letter.toLowerCase()
}
