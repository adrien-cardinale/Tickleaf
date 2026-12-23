import { sha256 } from "@noble/hashes/sha2.js"
import { utf8ToBytes } from "@noble/hashes/utils.js"

export type PkcePair = { verifier: string; challenge: string }

function toBase64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "")
}

export function randomText(byteCount = 32): string {
  return toBase64Url(crypto.getRandomValues(new Uint8Array(byteCount)))
}

/** Synchronous, unlike crypto.subtle: a browser blocks a window that is not opened right after the click. */
export function createPkcePair(verifier = randomText()): PkcePair {
  return { verifier, challenge: toBase64Url(sha256(utf8ToBytes(verifier))) }
}
