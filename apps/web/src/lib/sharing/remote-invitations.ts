import { z } from "zod"
import { deriveBytes, deriveVault, toBase64Url, toHex, type Vault } from "@/lib/crypto/envelope"
import { labels } from "@/lib/labels"
import { PAYLOAD_VERSION } from "@/lib/sync/sync-schemas"
import { deleteRemoteAccount, postToLog, pushResponseSchema, requestJson, SyncError } from "@/lib/sync/sync-transport"
import type { InviteLink } from "./invite-link"
import { nowOf, orGone, remoteConfig, type SharingRemote } from "./remote-log"

// An invitation is a log of one entry, which says who invites to what. The key of the space stands apart: the relay
// notes who takes it, ends the invitation in time, and lets nobody but its author withdraw it.

const READER_CHARS = 32

const createdSchema = pushResponseSchema.extend({ invitation: z.object({ expiresAt: z.string() }).optional() })
const keySchema = z.object({ key: z.string() })
const readersSchema = z.object({ readers: z.array(z.string()) })

export type InvitationContent = { preview: Record<string, unknown>; key: string; expiresAt: string }

/** The credentials that withdraw an invitation. All my devices derive them, and the link does not give them. */
async function ownerVault(remote: SharingRemote, vault: Vault): Promise<Vault> {
  const { userId } = vault.credentials
  const secret = toBase64Url(await deriveBytes(remote.masterKey, `space-invite/${userId}`))
  return { ...vault, credentials: { userId, secret } }
}

/** What I show the relay when I take the key: the same from all my devices, and nothing that tells who I am. */
export async function readerIdOf(remote: SharingRemote, inviteId: string): Promise<string> {
  return toHex(await deriveBytes(remote.masterKey, `invite-reader/${inviteId}`)).slice(0, READER_CHARS)
}

export async function createRemoteInvitation(
  remote: SharingRemote,
  { serverUrl, secret }: InviteLink,
  { preview, key, expiresAt }: InvitationContent,
): Promise<void> {
  const vault = await deriveVault(secret)
  const config = remoteConfig(remote, serverUrl, vault)
  const expiresIn = Math.max(1, Math.round((Date.parse(expiresAt) - nowOf(remote).getTime()) / 1000))
  const owner = (await ownerVault(remote, vault)).credentials.secret
  const entry = {
    data: await vault.encryptText(JSON.stringify({ v: PAYLOAD_VERSION, ...preview })),
    invitation: { owner, expiresIn, key: await vault.encryptText(key) },
  }
  const created = await postToLog(config, entry, createdSchema)
  if (created.invitation) return
  // An older relay kept the entry and ignored the rest: nobody could join, and the link would never end.
  await deleteRemoteAccount(config).catch(() => undefined)
  throw new Error(labels.sharing.errors.oldServer)
}

/** The key of the space, or null when the link leads to something else than an invitation. */
export async function takeInvitationKey(
  remote: SharingRemote,
  { serverUrl, secret }: InviteLink,
  reader: string,
): Promise<string | null> {
  const vault = await deriveVault(secret)
  const request = { method: "POST", body: JSON.stringify({ reader }) }
  try {
    const { key } = await orGone(
      requestJson(remoteConfig(remote, serverUrl, vault), "/api/invitation/key", request, keySchema),
    )
    return await vault.decryptText(key)
  } catch (error) {
    if (error instanceof SyncError && error.kind === "not-found") return null
    throw error
  }
}

/** Ends an invitation. Returns the readers who took its key: asking again gives them again. */
export async function withdrawInvitation(
  remote: SharingRemote,
  { serverUrl, secret }: InviteLink,
  isExpired: boolean,
): Promise<string[]> {
  const config = remoteConfig(remote, serverUrl, await ownerVault(remote, await deriveVault(secret)))
  try {
    return (
      await requestJson(
        config,
        `/api/invitation${isExpired ? "?expired=true" : ""}`,
        { method: "DELETE" },
        readersSchema,
      )
    ).readers
  } catch (error) {
    // The relay never had it: it was refused, or the relay lost it.
    if (error instanceof SyncError && error.kind === "not-found") return []
    throw error
  }
}
