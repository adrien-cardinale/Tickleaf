import { gcm } from "@noble/ciphers/aes.js"
import { x25519 } from "@noble/curves/ed25519.js"
import { hkdf } from "@noble/hashes/hkdf.js"
import { sha256 as nobleSha256 } from "@noble/hashes/sha2.js"

export type Primitives = {
  sha256(bytes: Uint8Array): Promise<Uint8Array>
  hkdfSha256(ikm: Uint8Array, salt: Uint8Array, info: Uint8Array, length: number): Promise<Uint8Array>
  aesGcmEncrypt(key: Uint8Array, iv: Uint8Array, aad: Uint8Array, plain: Uint8Array): Promise<Uint8Array>
  aesGcmDecrypt(key: Uint8Array, iv: Uint8Array, aad: Uint8Array, sealed: Uint8Array): Promise<Uint8Array>
  x25519PublicKey(privateKey: Uint8Array): Promise<Uint8Array>
  x25519SharedSecret(privateKey: Uint8Array, publicKey: Uint8Array): Promise<Uint8Array>
}

function subtle(): SubtleCrypto {
  const value = globalThis.crypto?.subtle
  if (!value) throw new Error("Web Crypto indisponible")
  return value
}

function buffer(bytes: Uint8Array): BufferSource {
  return bytes as BufferSource
}

function importAesKey(key: Uint8Array, usage: KeyUsage): Promise<CryptoKey> {
  return subtle().importKey("raw", buffer(key), "AES-GCM", false, [usage])
}

const X25519 = { name: "X25519" }
const X25519_BASE_POINT = Uint8Array.from({ length: 32 }, (_, index) => (index === 0 ? 9 : 0))
// Web Crypto has no raw format for X25519 private keys: this is the fixed start of their PKCS #8 encoding.
const PKCS8_X25519_PREFIX = [
  0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x6e, 0x04, 0x22, 0x04, 0x20,
]

async function webCryptoX25519(privateKey: Uint8Array, publicKey: Uint8Array): Promise<Uint8Array> {
  const pkcs8 = new Uint8Array([...PKCS8_X25519_PREFIX, ...privateKey])
  const own = await subtle().importKey("pkcs8", pkcs8, X25519, false, ["deriveBits"])
  const other = await subtle().importKey("raw", buffer(publicKey), X25519, false, [])
  return new Uint8Array(await subtle().deriveBits({ ...X25519, public: other }, own, 256))
}

export const webCryptoPrimitives: Primitives = {
  async sha256(bytes) {
    return new Uint8Array(await subtle().digest("SHA-256", buffer(bytes)))
  },
  async hkdfSha256(ikm, salt, info, length) {
    const key = await subtle().importKey("raw", buffer(ikm), "HKDF", false, ["deriveBits"])
    const bits = await subtle().deriveBits(
      { name: "HKDF", hash: "SHA-256", salt: buffer(salt), info: buffer(info) },
      key,
      length * 8,
    )
    return new Uint8Array(bits)
  },
  async aesGcmEncrypt(key, iv, aad, plain) {
    const cipher = await subtle().encrypt(
      { name: "AES-GCM", iv: buffer(iv), additionalData: buffer(aad) },
      await importAesKey(key, "encrypt"),
      buffer(plain),
    )
    return new Uint8Array(cipher)
  },
  async aesGcmDecrypt(key, iv, aad, sealed) {
    const plain = await subtle().decrypt(
      { name: "AES-GCM", iv: buffer(iv), additionalData: buffer(aad) },
      await importAesKey(key, "decrypt"),
      buffer(sealed),
    )
    return new Uint8Array(plain)
  },
  x25519PublicKey: (privateKey) => webCryptoX25519(privateKey, X25519_BASE_POINT),
  x25519SharedSecret: webCryptoX25519,
}

export const noblePrimitives: Primitives = {
  async sha256(bytes) {
    return nobleSha256(bytes)
  },
  async hkdfSha256(ikm, salt, info, length) {
    return hkdf(nobleSha256, ikm, salt, info, length)
  },
  async aesGcmEncrypt(key, iv, aad, plain) {
    return gcm(key, iv, aad).encrypt(plain)
  },
  async aesGcmDecrypt(key, iv, aad, sealed) {
    return gcm(key, iv, aad).decrypt(sealed)
  },
  async x25519PublicKey(privateKey) {
    return x25519.getPublicKey(privateKey)
  },
  async x25519SharedSecret(privateKey, publicKey) {
    return x25519.getSharedSecret(privateKey, publicKey)
  },
}

export function hasWebCrypto(): boolean {
  return typeof globalThis.crypto?.subtle?.digest === "function"
}

function active(): Primitives {
  return hasWebCrypto() ? webCryptoPrimitives : noblePrimitives
}

let webX25519: Promise<boolean> | null = null

// Older browsers have Web Crypto without X25519.
function hasWebX25519(): Promise<boolean> {
  webX25519 ??= webCryptoX25519(new Uint8Array(32).fill(1), X25519_BASE_POINT).then(
    () => true,
    () => false,
  )
  return webX25519
}

async function activeX25519(): Promise<Primitives> {
  return hasWebCrypto() && (await hasWebX25519()) ? webCryptoPrimitives : noblePrimitives
}

export const defaultPrimitives: Primitives = {
  sha256: (bytes) => active().sha256(bytes),
  hkdfSha256: (ikm, salt, info, length) => active().hkdfSha256(ikm, salt, info, length),
  aesGcmEncrypt: (key, iv, aad, plain) => active().aesGcmEncrypt(key, iv, aad, plain),
  aesGcmDecrypt: (key, iv, aad, sealed) => active().aesGcmDecrypt(key, iv, aad, sealed),
  x25519PublicKey: async (privateKey) => (await activeX25519()).x25519PublicKey(privateKey),
  x25519SharedSecret: async (privateKey, publicKey) => (await activeX25519()).x25519SharedSecret(privateKey, publicKey),
}

export const { sha256, hkdfSha256, aesGcmEncrypt, aesGcmDecrypt, x25519PublicKey, x25519SharedSecret } =
  defaultPrimitives
