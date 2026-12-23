import type { Space } from "@tickleaf/core"
import type { Db } from "@tickleaf/db"
import type { DbAccess } from "@/lib/sync/sync-transport"
import { isGenuineMember, type MemberKeys, memberIdOf, ownMemberKeys, pairVault } from "./member-keys"
import { LogGoneError, openRemoteLog, type RemoteLog, type SharingRemote } from "./remote-log"
import { type Rotation, readRotation } from "./rotation-notice"
import { listMembers } from "./spaces"

type Peer = { id: string; publicKey: string }
type SharedLog = Pick<Space, "id" | "serverUrl">

// A log that only two members can open. A removed member can delete the log of the space, which they still have the
// credentials of, but can neither read nor delete the notice left for each of the others here.
async function openMailbox(remote: SharingRemote, space: SharedLog, me: MemberKeys, peer: Peer): Promise<RemoteLog> {
  const vault = await pairVault(me.privateKey, peer.publicKey, `space-mailbox/${space.id}`)
  return openRemoteLog(remote, space.serverUrl, vault)
}

export async function postToMailboxes(
  remote: SharingRemote,
  space: SharedLog,
  me: MemberKeys,
  peers: readonly Peer[],
  rotation: Rotation,
): Promise<void> {
  for (const peer of peers) {
    try {
      await (await openMailbox(remote, space, me, peer)).append({ rotation })
    } catch {}
  }
}

async function readMailbox(
  remote: SharingRemote,
  space: SharedLog,
  me: MemberKeys,
  peer: Peer,
): Promise<Rotation | null> {
  try {
    for (const { plain } of await (await openMailbox(remote, space, me, peer)).read()) {
      const rotation = readRotation(plain)
      const authorId = rotation && (await memberIdOf(rotation.from))
      // Mine is there for my other devices.
      if (rotation && (authorId === peer.id || authorId === me.id)) return rotation
    }
    return null
  } catch (error) {
    // Anything else, such as a network failure, must not pass for "no new key".
    if (error instanceof LogGoneError) return null
    throw error
  }
}

async function readPeers(db: Db, masterKey: Uint8Array, space: Pick<Space, "id" | "memberId">) {
  const ownKeys = await ownMemberKeys(db, masterKey)
  const peers = await listMembers(db, space.id)
  return { me: ownKeys.get(space.memberId), peers: peers.filter((peer) => !ownKeys.has(peer.id)) }
}

export async function readMailboxes(
  access: DbAccess,
  remote: SharingRemote,
  space: Pick<Space, "id" | "serverUrl" | "memberId">,
): Promise<Rotation[]> {
  const { me, peers } = await access((db) => readPeers(db, remote.masterKey, space))
  if (!me) return []
  const found: Rotation[] = []
  for (const peer of peers) {
    if (!(await isGenuineMember(peer))) continue
    const rotation = await readMailbox(remote, space, me, peer)
    if (rotation) found.push(rotation)
  }
  return found
}
