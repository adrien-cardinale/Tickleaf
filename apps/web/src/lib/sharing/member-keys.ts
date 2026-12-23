import { type Db, spaces } from "@tickleaf/db"
import { deriveBytes, deriveVault, fromBase64, toBase64, toBase64Url, toHex, type Vault } from "@/lib/crypto/envelope"
import { sha256, x25519PublicKey, x25519SharedSecret } from "@/lib/crypto/primitives"

const MEMBER_ID_CHARS = 32
const encoder = new TextEncoder()

export type MemberKeys = { id: string; publicKey: string; privateKey: Uint8Array }

/** Left in my own row when I leave. No other member can make it up: all my devices know that I was not left out. */
export async function farewellOf({ privateKey }: Pick<MemberKeys, "privateKey">): Promise<string> {
  return toBase64Url(await deriveBytes(privateKey, "space-farewell"))
}

/** A member id is the hash of its public key: nobody can put another key on someone else's row unnoticed. */
export async function memberIdOf(publicKey: string): Promise<string> {
  return toHex(await sha256(encoder.encode(publicKey))).slice(0, MEMBER_ID_CHARS)
}

export async function isGenuineMember({ id, publicKey }: Pick<MemberKeys, "id" | "publicKey">): Promise<boolean> {
  return id === (await memberIdOf(publicKey))
}

/** Never stored: every device of one person derives the same keys from the master key and the space they joined. */
export async function memberKeysFor(masterKey: Uint8Array, joinedSpaceId: string): Promise<MemberKeys> {
  const privateKey = await deriveBytes(masterKey, `space-member/${joinedSpaceId}`)
  const publicKey = toBase64(await x25519PublicKey(privateKey))
  return { id: await memberIdOf(publicKey), publicKey, privateKey }
}

/** All my keys. A space changes id with its key while its members keep theirs, so the past ids count too. */
export async function ownMemberKeys(db: Db, masterKey: Uint8Array): Promise<Map<string, MemberKeys>> {
  const known = await db.select({ id: spaces.id }).from(spaces)
  const keys = await Promise.all(known.map(({ id }) => memberKeysFor(masterKey, id)))
  return new Map(keys.map((key) => [key.id, key]))
}

/** The vault that two members share and nobody else can derive, the other members included. */
export async function pairVault(privateKey: Uint8Array, publicKey: string, purpose: string): Promise<Vault> {
  const secret = await x25519SharedSecret(privateKey, fromBase64(publicKey))
  return deriveVault(await deriveBytes(secret, purpose))
}
