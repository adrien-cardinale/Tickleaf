import type { Vault } from "@/lib/crypto/envelope"
import { FileError } from "./file-error"

export const CHUNK_BYTES = 2 * 1024 * 1024
// The relay only sees the size rounded up, which is not enough to recognise a known document.
const PADDING_BYTES = 4096
const SEAL_BYTES = 29

const encoder = new TextEncoder()

export type RemoteContent = { id: string; size: number }

function paddedSize(size: number): number {
  return Math.max(1, Math.ceil(size / PADDING_BYTES)) * PADDING_BYTES
}

export function chunkCount(size: number): number {
  return Math.ceil(paddedSize(size) / CHUNK_BYTES)
}

export function allChunks(size: number): number[] {
  return Array.from({ length: chunkCount(size) }, (_, index) => index)
}

function chunkLength(size: number, index: number): number {
  return Math.min(CHUNK_BYTES, paddedSize(size) - index * CHUNK_BYTES)
}

// Written inside the encrypted part: the relay cannot swap two chunks, nor pass a file off as a log entry.
function chunkHeader(id: string, index: number): Uint8Array {
  return encoder.encode(`tickleaf-file/1/${id}/${index}\n`)
}

export function sealedChunkBytes({ id, size }: RemoteContent, index: number): number {
  return SEAL_BYTES + chunkHeader(id, index).length + chunkLength(size, index)
}

export async function sealChunk(vault: Vault, id: string, bytes: Uint8Array, index: number): Promise<Uint8Array> {
  const header = chunkHeader(id, index)
  const plain = new Uint8Array(header.length + chunkLength(bytes.length, index))
  plain.set(header)
  plain.set(bytes.subarray(index * CHUNK_BYTES, (index + 1) * CHUNK_BYTES), header.length)
  return vault.encrypt(plain)
}

async function decryptChunk(vault: Vault, sealed: Uint8Array): Promise<Uint8Array> {
  try {
    return await vault.decrypt(sealed)
  } catch {
    throw new FileError("corrupt")
  }
}

export async function openChunk(
  vault: Vault,
  { id, size }: RemoteContent,
  index: number,
  sealed: Uint8Array,
): Promise<Uint8Array> {
  const plain = await decryptChunk(vault, sealed)
  const header = chunkHeader(id, index)
  const isExpected = plain.length === header.length + chunkLength(size, index)
  if (!isExpected || header.some((byte, position) => plain[position] !== byte)) throw new FileError("corrupt")
  return plain.subarray(header.length, header.length + Math.min(CHUNK_BYTES, size - index * CHUNK_BYTES))
}
