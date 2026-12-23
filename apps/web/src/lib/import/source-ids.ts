import { sha256 } from "@noble/hashes/sha2.js"
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js"

const PROVIDER = "microsoft-todo"
const KEY_LENGTH = 12

function digest(parts: readonly string[]): string {
  return bytesToHex(sha256(utf8ToBytes(JSON.stringify([PROVIDER, ...parts]))))
}

/** Short stand-in for a Graph identifier, which can take 150 characters. */
export function sourceKey(graphId: string): string {
  return digest([graphId]).slice(0, KEY_LENGTH)
}

/**
 * Same source, same row: two devices of one person that import before they sync end up with one copy.
 * Laid out as a version 8 UUID, the one meant for custom content.
 */
export function rowIdFor(kind: "list" | "task" | "step" | "file", ...keys: string[]): string {
  const hex = digest([kind, ...keys])
  const variant = ((Number.parseInt(hex.charAt(16), 16) & 0x3) | 0x8).toString(16)
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`
}

/** Attachments have no source of their own: this key, kept on their task, tells which files are already here. */
export function fileKeyFor(taskGraphId: string, attachmentGraphId: string): string {
  return digest(["file", taskGraphId, attachmentGraphId]).slice(0, KEY_LENGTH)
}
