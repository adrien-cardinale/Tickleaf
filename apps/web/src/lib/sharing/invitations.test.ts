import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { deriveVault } from "../crypto/envelope"
import { labels } from "../labels"
import { seedUpdateClock } from "../services/clock"
import type { FetchLike } from "../sync/sync-transport"
import {
  closeRelays,
  family,
  invite,
  join,
  namesIn,
  newSpace,
  onlySpace,
  openRelay,
  type Person,
  person,
  relay,
  syncAll,
} from "../test-support/family"
import { SERVER_URL, syncDevice } from "../test-support/space-devices"
import { acceptInvite, listInvites, parseInviteLink, readInvitation, turnOffInvite } from "./index"
import { deleteExpiredInvites } from "./invites"
import { readerIdOf, takeInvitationKey } from "./remote-invitations"
import { openRemoteLog } from "./remote-log"

const errors = labels.sharing.errors

beforeEach(() => {
  seedUpdateClock(null)
  openRelay()
})

afterEach(() => {
  seedUpdateClock(null)
  closeRelays()
})

/** Takes the key of the space the way the app does, then never joins. */
async function takeKeyOnly(someone: Person, link: string): Promise<string | null> {
  const opened = await parseInviteLink(link)
  const { userId } = (await deriveVault(opened.secret)).credentials
  return takeInvitationKey(someone.remote, opened, await readerIdOf(someone.remote, userId))
}

async function turnOff(by: Person, id: string): Promise<boolean> {
  return turnOffInvite(by.access, by.remote, (await onlySpace(by)).id, id)
}

describe("lien d’invitation désactivé", () => {
  test("change la clé quand quelqu’un l’a prise sans rejoindre", async () => {
    const { ana, bo, space } = await family()
    const [exposed, other] = [await invite(ana), await invite(ana)]
    const eve = await person("Eve")
    expect(await takeKeyOnly(eve, exposed.link)).toBe(space.key)
    expect(await turnOff(ana, exposed.id)).toBe(true)
    await syncAll(bo, ana)
    expect((await onlySpace(ana)).id).not.toBe(space.id)
    expect((await onlySpace(bo)).id).toBe((await onlySpace(ana)).id)
    expect(await namesIn(ana)).toEqual(["Ana", "Bo", "Mallory"])
    expect(await listInvites(ana.remote, space)).toEqual([])
    await expect(acceptInvite(eve.access, eve.remote, other.link, "Eve")).rejects.toThrow(errors.revokedInvite)
  })

  test("garde la clé quand tous ceux qui l’ont prise ont rejoint, même sans que cet appareil le sache encore", async () => {
    const { ana, space } = await family()
    const { link, id } = await invite(ana)
    const zed = await person("Zed")
    await join(zed, link)
    const tablet = await person("Zed", { masterKey: zed.masterKey })
    await join(tablet, link)
    expect(await turnOff(ana, id)).toBe(false)
    expect((await onlySpace(ana)).id).toBe(space.id)
  })

  test("garde la clé quand l’invitation a seulement été lue", async () => {
    const { ana, space } = await family()
    const { link, id } = await invite(ana)
    await readInvitation((await person("Eve")).remote, link)
    expect(await turnOff(ana, id)).toBe(false)
    expect((await onlySpace(ana)).id).toBe(space.id)
    expect(await listInvites(ana.remote, space)).toHaveLength(1)
  })

  test("reste dans la liste tant que la clé n’a pas pu changer", async () => {
    const { ana, space } = await family()
    const { link, id } = await invite(ana)
    await takeKeyOnly(await person("Eve"), link)
    ana.fetch = async (url, init) => {
      const opensLog = init.method === "POST" && !JSON.stringify(init.headers).includes(space.id)
      return opensLog ? new Response("{}", { status: 403 }) : relay.fetch(url, init)
    }
    await expect(turnOff(ana, id)).rejects.toThrow()
    ana.fetch = relay.fetch
    expect((await listInvites(ana.remote, space)).map((one) => one.id)).toContain(id)
    expect(await turnOff(ana, id)).toBe(true)
  })
})

describe("invitation tenue par le relais", () => {
  test("expire à l’heure du relais, quelle que soit celle de l’appareil", async () => {
    let now = Date.now()
    openRelay({ now: () => new Date(now) })
    const [ana, bo] = [await person("Ana"), await person("Bo")]
    await newSpace(ana)
    const { link } = await invite(ana, { expiresInDays: 1 })
    now += 2 * 24 * 60 * 60 * 1000
    await expect(readInvitation(bo.remote, link)).rejects.toThrow(errors.expiredInvite)
    await expect(acceptInvite(bo.access, bo.remote, link, "Bo")).rejects.toThrow(errors.expiredInvite)
  })

  test("reste dite expirée une fois que l’appareil de son auteur l’a rangée", async () => {
    let now = Date.now()
    openRelay({ now: () => new Date(now) })
    const { ana } = await family()
    const { link } = await invite(ana, { expiresInDays: 1 })
    now += 2 * 24 * 60 * 60 * 1000
    await deleteExpiredInvites({ ...ana.remote, now: () => new Date(now) }, await onlySpace(ana))
    expect(await listInvites(ana.remote, await onlySpace(ana))).toHaveLength(1)
    await expect(readInvitation(ana.remote, link)).rejects.toThrow(errors.expiredInvite)
  })

  test("qui a le lien ne peut ni la remplacer, ni l’effacer", async () => {
    const { ana } = await family()
    const { link } = await invite(ana)
    const eve = await person("Eve")
    const log = openRemoteLog(eve.remote, SERVER_URL, await deriveVault((await parseInviteLink(link)).secret))
    await expect(log.append({ invite: { space: "Piège" } })).rejects.toThrow()
    await expect(log.remove()).rejects.toThrow()
    expect((await readInvitation(eve.remote, link)).spaceName).toBe("Famille")
  })

  test("une clé qui n’est pas celle de l’espace annoncé est refusée", async () => {
    const { ana } = await family()
    const { link } = await invite(ana)
    const eve = await person("Eve")
    const swapped = await (await deriveVault((await parseInviteLink(link)).secret)).encryptText(btoa("x".repeat(32)))
    eve.fetch = async (url, init) =>
      url.endsWith("/invitation/key") ? Response.json({ key: swapped }) : relay.fetch(url, init)
    await expect(acceptInvite(eve.access, eve.remote, link, "Eve")).rejects.toThrow(errors.invalidInvite)
  })
})

describe("relais plus ancien que l’application", () => {
  /** A relay from before invitations: it ignores what it does not know. */
  const outdated: FetchLike = async (url, init) => {
    if (url.includes("/api/invitation")) return Response.json({ error: "Ressource introuvable" }, { status: 404 })
    const body = typeof init.body === "string" ? JSON.parse(init.body) : undefined
    return relay.fetch(url, { ...init, body: body && JSON.stringify({ ...body, invitation: undefined }) })
  }

  test("dit que le serveur est trop ancien, sans laisser de lien ni d’invitation", async () => {
    const ana = await person("Ana")
    const space = await newSpace(ana)
    ana.fetch = outdated
    const before = relay.requests.length
    await expect(invite(ana)).rejects.toThrow(errors.oldServer)
    expect(await listInvites(ana.remote, space)).toEqual([])
    const opened = relay.requests
      .slice(before)
      .filter(({ method, path }) => method === "DELETE" && path === "/api/account")
    expect(opened).toHaveLength(1)
    const id = opened[0]?.authorization.slice("Bearer ".length).split(".")[0] ?? ""
    expect(relay.store.status(id).lastSeq).toBe(0)
    await syncDevice(ana)
    expect(await namesIn(ana)).toEqual(["Ana"])
  })
})
