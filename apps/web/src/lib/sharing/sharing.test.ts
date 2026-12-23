import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import type { Space } from "@tickleaf/core"
import { type Db, members, spaces, syncState, tasks } from "@tickleaf/db"
import { eq, isNull } from "@tickleaf/db/orm"
import { createApi } from "../../../../server/src/app"
import { openStore, type Store, type StoreOptions } from "../../../../server/src/store"
import { deriveVault, fromBase64, toBase64 } from "../crypto/envelope"
import { generateMasterKey } from "../crypto/master-key"
import { labels } from "../labels"
import { seedUpdateClock } from "../services/clock"
import { createProject, listProjects } from "../services/projects"
import { createTask, listAllTasks, setFocus, updateTask } from "../services/tasks"
import { PAYLOAD_VERSION } from "../sync/sync-schemas"
import type { FetchLike } from "../sync/sync-transport"
import { type Device, openDevice, readableIn, SERVER_URL, syncDevice, syncSpace } from "../test-support/space-devices"
import {
  acceptInvite,
  createInvite,
  createSpace,
  isGone,
  leaveSpace,
  listInvites,
  listMembers,
  listSpaces,
  maintainSpaces,
  parseInviteLink,
  readInvitation,
  removeMember,
  renameSpace,
  revokeInvite,
  rotationOf,
  shareProject,
  spaceVault,
  stopSharingProject,
} from "./index"
import { postToMailboxes } from "./mailboxes"
import { memberKeysFor } from "./member-keys"
import { openRemoteLog } from "./remote-log"
import { planRotation } from "./rotation"

const DAY_MS = 24 * 60 * 60 * 1000
const errors = labels.sharing.errors

let store: Store
let relayFetch: FetchLike
const opened: Store[] = []

function openRelay(options: StoreOptions = {}): void {
  store = openStore(":memory:", options)
  opened.push(store)
  const api = createApi({ store })
  relayFetch = async (url, init) => api.request(url, init)
}

beforeEach(() => {
  seedUpdateClock(null)
  openRelay()
})

afterEach(() => {
  seedUpdateClock(null)
  for (const relay of opened.splice(0)) relay.close()
})

type Person = Device & { name: string }

async function person(name: string, options: { masterKey?: Uint8Array; hasRelay?: boolean } = {}): Promise<Person> {
  const device = await openDevice((url, init) => relayFetch(url, init), options.masterKey, options.hasRelay ?? true)
  return Object.assign(device, { name })
}

async function newSpace(owner: Person, name = "Famille"): Promise<Space> {
  const { db, masterKey } = owner
  const space = await createSpace(db, { name, memberName: owner.name, serverUrl: SERVER_URL, masterKey })
  await syncDevice(owner)
  return space
}

async function onlySpace(device: Device): Promise<Space> {
  const [space, ...others] = await listSpaces(device.db)
  expect(others).toEqual([])
  if (!space) throw new Error("missing space")
  return space
}

async function invite(owner: Person, options = {}) {
  return createInvite(owner.remote, await onlySpace(owner), { inviterName: owner.name, ...options })
}

async function join(guest: Person, link: string): Promise<Space> {
  const space = await acceptInvite(guest.access, guest.remote, link, guest.name)
  await syncDevice(guest)
  return space
}

async function sharedList(owner: Person, spaceId: string, titles: readonly string[] = ["Pain", "Lait"]) {
  const project = await createProject(owner.db, "Courses")
  for (const title of titles) await createTask(owner.db, { title, due: null, projectId: project.id })
  const shared = await shareProject(owner.db, project.id, spaceId)
  await syncDevice(owner)
  return shared
}

/** Ana owns a list, Bo and Mallory joined it, and everyone is up to date. */
async function family() {
  const [ana, bo, mallory] = [await person("Ana"), await person("Bo"), await person("Mallory")]
  const space = await newSpace(ana)
  const list = await sharedList(ana, space.id)
  const { link } = await invite(ana)
  await join(bo, link)
  await join(mallory, link)
  await syncAll(ana, bo, mallory)
  return { ana, bo, mallory, space, list }
}

async function syncAll(...devices: Device[]): Promise<void> {
  for (let round = 0; round < 3; round += 1) for (const device of devices) await syncDevice(device)
}

async function titlesOf({ db }: Device): Promise<string[]> {
  return (await listAllTasks(db)).map((task) => task.title).sort()
}

async function namesIn(device: Device): Promise<string[]> {
  return (await listMembers(device.db, (await onlySpace(device)).id)).map((member) => member.name).sort()
}

async function memberNamed(device: Device, name: string): Promise<string> {
  const member = (await listMembers(device.db, (await onlySpace(device)).id)).find((row) => row.name === name)
  if (!member) throw new Error(`missing member ${name}`)
  return member.id
}

async function taskNamed(device: Device, title: string) {
  const task = (await listAllTasks(device.db)).find((row) => row.title === title)
  if (!task) throw new Error(`missing task ${title}`)
  return task
}

async function addTask(device: Device, title: string) {
  const [project] = (await listProjects(device.db)).filter((candidate) => candidate.spaceId !== null)
  return createTask(device.db, { title, due: null, projectId: project?.id ?? null })
}

async function remove(by: Person, name: string) {
  return removeMember(by.access, by.remote, (await onlySpace(by)).id, await memberNamed(by, name))
}

function spaceLog(device: Device, space: Space) {
  return spaceVault(space).then((vault) => openRemoteLog(device.remote, space.serverUrl, vault))
}

/** A change of key that Mallory prepares for the others, without herself on the list. */
async function trapFor(mallory: Person, space: Space) {
  const me = await memberKeysFor(mallory.masterKey, space.id)
  const others = (await listMembers(mallory.db, space.id)).filter(({ id }) => id !== me.id)
  const { key, rotation } = await planRotation(space.id, others, me)
  return { rotation, space: { key: toBase64(key), serverUrl: SERVER_URL } }
}

async function pendingTasks(db: Db): Promise<number> {
  return (await db.select().from(tasks).where(isNull(tasks.syncVersion))).length
}

describe("invitation", () => {
  test("un membre rejoint, voit la liste, et chacun voit les changements de l’autre", async () => {
    const { ana, bo, mallory } = await family()
    expect(await titlesOf(bo)).toEqual(["Lait", "Pain"])
    expect(await namesIn(ana)).toEqual(["Ana", "Bo", "Mallory"])
    await updateTask(bo.db, (await taskNamed(bo, "Pain")).id, { title: "Pain complet" })
    await syncAll(bo, ana, mallory)
    expect(await titlesOf(ana)).toEqual(["Lait", "Pain complet"])
    const colors = (await listMembers(ana.db, (await onlySpace(ana)).id)).map((member) => member.color)
    expect(new Set(colors).size).toBe(3)
  })

  test("annonce l’espace et l’auteur sans rejoindre", async () => {
    const [ana, bo] = [await person("Ana"), await person("Bo")]
    await newSpace(ana)
    const { link, appLink, expiresAt } = await invite(ana)
    const spaceId = (await onlySpace(ana)).id
    const expected = { spaceId, spaceName: "Famille", inviterName: "Ana", listNames: [], expiresAt }
    expect(await readInvitation(bo.remote, link)).toEqual(expected)
    expect(await readInvitation(bo.remote, appLink)).toEqual(expected)
    expect(await listSpaces(bo.db)).toEqual([])
  })

  test("le relais ne reçoit ni le secret, ni la clé, ni les noms", async () => {
    const seen: string[] = []
    const direct = relayFetch
    relayFetch = (url, init) => {
      seen.push(url, JSON.stringify(init.headers), String(init.body ?? ""))
      return direct(url, init)
    }
    const { ana } = await family()
    const { link } = await invite(ana)
    const secret = link.split("#1.")[1] ?? ""
    const traffic = seen.join("\n")
    for (const text of [secret, (await onlySpace(ana)).key, "Mallory", "Famille", "Courses"]) {
      expect(text.length).toBeGreaterThan(0)
      expect(traffic).not.toContain(text)
    }
  })

  test("un compte sans relais personnel rejoint quand même", async () => {
    const ana = await person("Ana")
    const space = await newSpace(ana)
    await sharedList(ana, space.id)
    const local = await person("Lou", { hasRelay: false })
    await createTask(local.db, { title: "Secret", due: null, projectId: null })
    const joined = await join(local, (await invite(ana)).link)
    expect(joined.serverUrl).toBe(SERVER_URL)
    expect(await titlesOf(local)).toEqual(["Lait", "Pain", "Secret"])
    await syncAll(ana, local)
    expect(await titlesOf(ana)).toEqual(["Lait", "Pain"])
    expect(store.status((await deriveVault(local.masterKey)).credentials.userId).lastSeq).toBe(0)
  })

  test("la même personne rejoint deux fois sans devenir deux membres", async () => {
    const ana = await person("Ana")
    await newSpace(ana)
    const { link } = await invite(ana)
    const masterKey = generateMasterKey()
    const [phone, laptop] = [await person("Bo", { masterKey }), await person("Bo", { masterKey })]
    const first = await acceptInvite(phone.access, phone.remote, link, "Bo")
    const second = await acceptInvite(laptop.access, laptop.remote, link, "Bo (portable)")
    expect(second.memberId).toBe(first.memberId)
    expect((await acceptInvite(phone.access, phone.remote, link, "Encore")).id).toBe(first.id)
    await syncAll(phone, laptop, ana)
    expect(await namesIn(ana)).toHaveLength(2)
    expect(await namesIn(phone)).toEqual(await namesIn(laptop))
  })

  test("un second appareil retrouve l’espace par le journal personnel", async () => {
    const { bo } = await family()
    const tablet = await person("Bo", { masterKey: bo.masterKey })
    await syncDevice(tablet)
    expect(await titlesOf(tablet)).toEqual(["Lait", "Pain"])
    expect(await namesIn(tablet)).toHaveLength(3)
  })

  test("refuse une invitation expirée, que l’appareil de l’auteur efface", async () => {
    const [ana, bo] = [await person("Ana"), await person("Bo")]
    const space = await newSpace(ana)
    const { link, id } = await invite(ana, { expiresInDays: 2 })
    const later = () => new Date(Date.now() + 3 * DAY_MS)
    await expect(acceptInvite(bo.access, { ...bo.remote, now: later }, link, "Bo")).rejects.toThrow(
      errors.expiredInvite,
    )
    expect(store.status(id).lastSeq).toBe(1)
    const tablet = await person("Ana", { masterKey: ana.masterKey })
    await syncDevice(tablet)
    await maintainSpaces(tablet.access, { ...tablet.remote, now: later })
    expect(store.status(id).lastSeq).toBe(0)
    expect(await listInvites(ana.remote, space)).toEqual([])
  })

  test("révoquer efface l’invitation du relais, depuis n’importe lequel de mes appareils", async () => {
    const [ana, bo] = [await person("Ana"), await person("Bo")]
    const space = await newSpace(ana)
    const [kept, revoked] = [await invite(ana), await invite(ana)]
    const tablet = await person("Ana", { masterKey: ana.masterKey })
    await syncDevice(tablet)
    expect((await listInvites(tablet.remote, space)).map(({ id }) => id)).toEqual([kept.id, revoked.id])
    await revokeInvite(tablet.remote, space, revoked.id)
    expect((await listInvites(ana.remote, space)).map(({ link }) => link)).toEqual([kept.link])
    await expect(acceptInvite(bo.access, bo.remote, revoked.link, "Bo")).rejects.toThrow(errors.revokedInvite)
    await join(bo, kept.link)
  })

  test("refuse un contenu d’invitation malveillant", async () => {
    const bo = await person("Bo")
    const secret = crypto.getRandomValues(new Uint8Array(16))
    const link = `${SERVER_URL}/join#1.${Buffer.from(secret).toString("base64url")}`
    expect((await parseInviteLink(link)).secret).toEqual(secret)
    await expect(acceptInvite(bo.access, bo.remote, link, "Bo")).rejects.toThrow(errors.revokedInvite)
    const log = openRemoteLog(bo.remote, SERVER_URL, await deriveVault(secret))
    await log.append({ invite: { key: btoa("court"), space: "x", from: "y", expiresAt: "2099-01-01T00:00:00.000Z" } })
    await expect(acceptInvite(bo.access, bo.remote, link, "Bo")).rejects.toThrow(errors.invalidInvite)
    expect(await listSpaces(bo.db)).toEqual([])
  })
})

describe("clés des membres", () => {
  test("se retrouvent sur chaque appareil, et diffèrent d’un espace à l’autre", async () => {
    const masterKey = generateMasterKey()
    const [first, again] = [await memberKeysFor(masterKey, "a"), await memberKeysFor(masterKey, "a")]
    expect(again).toEqual(first)
    expect((await memberKeysFor(masterKey, "b")).id).not.toBe(first.id)
  })

  test("l’identifiant de l’espace est celui de son journal", async () => {
    const space = await newSpace(await person("Ana"))
    expect((await spaceVault(space)).credentials.userId).toBe(space.id)
    expect(fromBase64(space.key)).toHaveLength(32)
  })

  test("renommer un espace ne concerne que mes appareils", async () => {
    const { ana, bo, space } = await family()
    await renameSpace(ana.db, space.id, " Chez nous ")
    const tablet = await person("Ana", { masterKey: ana.masterKey })
    await syncAll(ana, bo, tablet)
    expect((await onlySpace(tablet)).name).toBe("Chez nous")
    expect((await onlySpace(bo)).name).toBe("Famille")
  })
})

describe("partage entre membres", () => {
  test("le focus et le rappel de l’un ne quittent pas ses appareils", async () => {
    const { ana, bo, space } = await family()
    const tablet = await person("Ana", { masterKey: ana.masterKey })
    const task = await taskNamed(ana, "Pain")
    await setFocus(ana.db, [task.id], "2026-12-24")
    await updateTask(ana.db, task.id, { reminderAt: "2026-12-24T08:00:00.000Z" })
    await syncAll(ana, bo, tablet)
    expect((await taskNamed(tablet, "Pain")).focusDate).toBe("2026-12-24")
    expect(await taskNamed(bo, "Pain")).toMatchObject({ focusDate: null, reminderAt: null })
    expect(await readableIn(ana, space)).not.toContain("2026-12-24")
  })

  test("arrêter le partage me laisse une copie et retire la liste aux autres", async () => {
    const { ana, bo, mallory, list } = await family()
    await stopSharingProject(ana.db, list.id)
    await syncAll(ana, bo, mallory)
    expect(await titlesOf(ana)).toEqual(["Lait", "Pain"])
    expect((await listAllTasks(ana.db)).every((task) => task.spaceId === null)).toBe(true)
    expect(await titlesOf(bo)).toEqual([])
    expect(await listProjects(bo.db)).toEqual([])
  })
})

describe("départ d’un membre", () => {
  test("quitter efface l’espace de tous mes appareils et ne retire rien aux autres", async () => {
    const { ana, bo, mallory, space } = await family()
    const tablet = await person("Bo", { masterKey: bo.masterKey })
    await syncDevice(tablet)
    await setFocus(bo.db, [(await taskNamed(bo, "Pain")).id], "2026-12-24")
    await createTask(bo.db, { title: "Perso", due: null, projectId: null })
    await leaveSpace(bo.access, bo.remote, space.id)
    await syncAll(bo, tablet, ana, mallory)
    for (const device of [bo, tablet]) {
      expect(await titlesOf(device)).toEqual(["Perso"])
      expect(await listSpaces(device.db)).toEqual([])
      expect(await device.db.select().from(members)).toEqual([])
    }
    expect(await titlesOf(ana)).toEqual(["Lait", "Pain"])
    expect(await namesIn(ana)).toEqual(["Ana", "Mallory"])
  })

  test("envoie mes derniers changements avant de partir, et permet de revenir", async () => {
    const { ana, bo, space } = await family()
    await addTask(bo, "Beurre")
    await leaveSpace(bo.access, bo.remote, space.id)
    await syncDevice(ana)
    expect(await titlesOf(ana)).toEqual(["Beurre", "Lait", "Pain"])
    await join(bo, (await invite(ana)).link)
    await syncAll(ana, bo)
    expect(await titlesOf(bo)).toEqual(["Beurre", "Lait", "Pain"])
    expect(await namesIn(ana)).toEqual(["Ana", "Bo", "Mallory"])
  })

  test("hors ligne, rien ne change", async () => {
    const { bo, space } = await family()
    const offline = { ...bo.remote, syncSpace: undefined, fetch: () => Promise.reject(new Error("coupure")) }
    await expect(leaveSpace(bo.access, offline, space.id)).rejects.toThrow()
    expect((await onlySpace(bo)).id).toBe(space.id)
  })
})

describe("retrait d’un membre", () => {
  test("les autres suivent seuls, sans doublon, et la personne retirée ne lit plus rien", async () => {
    const { ana, bo, mallory, space } = await family()
    const before = (await listAllTasks(bo.db)).map((task) => task.id).sort()
    const renewed = await remove(ana, "Mallory")
    expect(renewed.id).not.toBe(space.id)
    await addTask(ana, "Beurre")
    await syncAll(ana, bo, mallory)
    expect(await titlesOf(bo)).toEqual(["Beurre", "Lait", "Pain"])
    expect((await listAllTasks(bo.db)).map((task) => task.id)).toEqual(expect.arrayContaining(before))
    expect((await onlySpace(bo)).id).toBe(renewed.id)
    expect(await namesIn(bo)).toEqual(["Ana", "Bo"])
    expect(await titlesOf(mallory)).toEqual([])
    expect(await listSpaces(mallory.db)).toEqual([])
    expect(await readableIn(mallory, space)).not.toContain("Beurre")
  })

  test("un membre hors ligne garde ses changements, qui ne passent pas par l’ancien journal", async () => {
    const { ana, bo, mallory, space } = await family()
    await updateTask(bo.db, (await taskNamed(bo, "Pain")).id, { title: "Pain complet" })
    await addTask(bo, "Œufs")
    await remove(ana, "Mallory")
    await syncAll(bo, ana)
    for (const device of [ana, bo]) expect(await titlesOf(device)).toEqual(["Lait", "Pain complet", "Œufs"])
    const readable = await readableIn(mallory, space)
    expect(readable).not.toContain("Œufs")
    expect(readable).not.toContain("Pain complet")
  })

  test("un changement envoyé à l’ancien journal juste après l’annonce arrive dans le nouveau", async () => {
    const { ana, bo, space } = await family()
    await addTask(bo, "Trop tard")
    await syncSpace(bo, space.id, () => remove(ana, "Mallory"))
    expect(await readableIn(ana, space)).toContain("Trop tard")
    expect(await pendingTasks(bo.db)).toBe(0)
    await syncAll(bo, ana)
    for (const device of [ana, bo]) expect(await titlesOf(device)).toEqual(["Lait", "Pain", "Trop tard"])
    const tablet = await person("Ana", { masterKey: ana.masterKey })
    await syncDevice(tablet)
    expect(await titlesOf(tablet)).toEqual(["Lait", "Pain", "Trop tard"])
  })

  test("mes appareils suivent dans n’importe quel ordre, même avec des changements en attente", async () => {
    const { ana, bo, mallory } = await family()
    const tablet = await person("Bo", { masterKey: bo.masterKey })
    await syncDevice(tablet)
    await addTask(tablet, "Depuis la tablette")
    await remove(ana, "Mallory")
    await syncDevice(bo)
    await syncAll(tablet, bo, ana, mallory)
    for (const device of [ana, bo, tablet]) {
      expect(await titlesOf(device)).toEqual(["Depuis la tablette", "Lait", "Pain"])
      expect(await namesIn(device)).toEqual(["Ana", "Bo"])
    }
  })

  test("l’appareil de l’auteur interrompu après l’annonce reprend comme les autres", async () => {
    const { ana, bo } = await family()
    let posts = 0
    const cut: FetchLike = async (url, init) => {
      if (init.method === "POST") posts += 1
      const response = await relayFetch(url, init)
      if (posts === 2) throw new Error("coupure")
      return response
    }
    const mallory = await memberNamed(ana, "Mallory")
    const space = await onlySpace(ana)
    await expect(removeMember(ana.access, { ...ana.remote, fetch: cut }, space.id, mallory)).rejects.toThrow()
    expect((await onlySpace(ana)).id).toBe(space.id)
    await syncAll(ana, bo)
    expect((await onlySpace(ana)).id).not.toBe(space.id)
    expect((await onlySpace(bo)).id).toBe((await onlySpace(ana)).id)
    expect(await titlesOf(bo)).toEqual(["Lait", "Pain"])
    expect(await namesIn(ana)).toEqual(["Ana", "Bo"])
  })

  for (const [name, targets] of [
    ["deux personnes différentes", ["Mallory", "Zed"]],
    ["la même personne", ["Mallory", "Mallory"]],
  ] as const) {
    test(`deux membres retirent ${name} au même moment`, async () => {
      const { ana, bo, mallory, space } = await family()
      const zed = await person("Zed")
      await join(zed, (await invite(ana)).link)
      await syncAll(ana, bo, mallory, zed)
      const [forAna, forBo] = [await memberNamed(ana, targets[0]), await memberNamed(bo, targets[1])]
      await addTask(ana, "De Ana")
      await addTask(bo, "De Bo")

      const bothReady = Promise.withResolvers<void>()
      let waiting = 0
      const meeting = (person: Person): Person["remote"] => ({
        ...person.remote,
        fetch: async (url, init) => {
          // Each one holds back the announcement (its second POST once the new log is open) until the other is there.
          if (init.method === "POST" && String(init.headers && JSON.stringify(init.headers)).includes(space.id)) {
            waiting += 1
            if (waiting >= 2) bothReady.resolve()
            await bothReady.promise
          }
          return relayFetch(url, init)
        },
        syncSpace: person.remote.syncSpace,
      })
      await syncAll(ana, bo)
      const [byAna, byBo] = await Promise.all([
        removeMember(ana.access, meeting(ana), space.id, forAna),
        removeMember(bo.access, meeting(bo), space.id, forBo),
      ])
      expect(waiting).toBe(2)
      await syncAll(ana, bo, mallory, zed)
      expect((await onlySpace(ana)).id).toBe((await onlySpace(bo)).id)
      expect([byAna.id, byBo.id]).toContain((await onlySpace(ana)).id)
      const gone = new Set<string>(targets)
      const expected = ["Ana", "Bo", "Mallory", "Zed"].filter((name) => !gone.has(name))
      for (const device of [ana, bo]) {
        expect(await namesIn(device)).toEqual(expected)
        expect(await titlesOf(device)).toEqual(["De Ana", "De Bo", "Lait", "Pain"])
      }
      for (const guest of [mallory, zed]) {
        const stays = expected.includes(guest.name)
        expect((await listSpaces(guest.db)).length).toBe(stays ? 1 : 0)
        expect((await titlesOf(guest)).length).toBe(stays ? 4 : 0)
      }
    })
  }

  test("les liens envoyés avant le retrait ne donnent plus accès à rien", async () => {
    const { ana, bo } = await family()
    const fromBo = await invite(bo)
    const fromAna = await invite(ana)
    await remove(ana, "Mallory")
    for (const { link } of [fromAna, fromBo]) {
      const eve = await person("Eve")
      await expect(acceptInvite(eve.access, eve.remote, link, "Eve")).rejects.toThrow(errors.revokedInvite)
    }
    expect(store.status(fromBo.id).lastSeq).toBe(1)
    await syncAll(bo)
    expect(store.status(fromBo.id).lastSeq).toBe(0)
  })

  test("libère les tâches ouvertes de la personne retirée, et accepte son retour par un nouveau lien", async () => {
    const { ana, bo, mallory } = await family()
    const task = await taskNamed(ana, "Pain")
    await updateTask(ana.db, task.id, { assigneeId: await memberNamed(ana, "Mallory") })
    await remove(ana, "Mallory")
    await syncAll(ana, bo, mallory)
    expect((await taskNamed(bo, "Pain")).assigneeId).toBeNull()
    await join(mallory, (await invite(ana)).link)
    await syncAll(ana, bo, mallory)
    expect(await namesIn(bo)).toEqual(["Ana", "Bo", "Mallory"])
    expect(await titlesOf(mallory)).toEqual(["Lait", "Pain"])
  })

  test("refuse de se retirer soi-même et ne change rien si le relais refuse le nouveau journal", async () => {
    const { ana, space } = await family()
    await expect(remove(ana, "Ana")).rejects.toThrow(errors.ownRemoval)
    await expect(removeMember(ana.access, ana.remote, space.id, "inconnu")).rejects.toThrow(errors.memberNotFound)
    const closed: FetchLike = async (url, init) =>
      init.method === "POST" && !JSON.stringify(init.headers).includes(space.id)
        ? new Response(JSON.stringify({ error: "fermé" }), { status: 403 })
        : relayFetch(url, init)
    const mallory = await memberNamed(ana, "Mallory")
    await expect(removeMember(ana.access, { ...ana.remote, fetch: closed }, space.id, mallory)).rejects.toThrow()
    expect((await onlySpace(ana)).id).toBe(space.id)
    expect(JSON.stringify(await (await spaceLog(ana, space)).read())).not.toContain("rotation")
  })
})

describe("membre malveillant ou défaillant", () => {
  async function deleteLog(by: Person, space: Space) {
    await (await spaceLog(by, space)).remove()
  }

  test("effacer l’ancien journal après son retrait n’empêche pas les autres de suivre", async () => {
    const { ana, bo, mallory, space } = await family()
    await addTask(bo, "Œufs")
    await remove(ana, "Mallory")
    await deleteLog(mallory, space)
    await syncAll(bo, ana)
    expect((await onlySpace(bo)).id).toBe((await onlySpace(ana)).id)
    for (const device of [ana, bo]) expect(await titlesOf(device)).toEqual(["Lait", "Pain", "Œufs"])
  })

  test("effacer le journal de l’espace n’arrête que lui, et retirer le coupable le répare", async () => {
    const { ana, bo, mallory, space } = await family()
    await deleteLog(mallory, space)
    await createTask(ana.db, { title: "Perso", due: null, projectId: null })
    await syncAll(ana, bo)
    expect(await isGone(ana.db, space.id)).toBe(true)
    expect(await titlesOf(ana)).toEqual(["Lait", "Pain", "Perso"])
    const tablet = await person("Ana", { masterKey: ana.masterKey })
    await syncDevice(tablet)
    expect(await titlesOf(tablet)).toEqual(["Perso"])
    await remove(ana, "Mallory")
    await syncAll(ana, bo, tablet)
    expect(await titlesOf(bo)).toEqual(["Lait", "Pain"])
    expect(await titlesOf(tablet)).toEqual(["Lait", "Pain", "Perso"])
  })

  test("couper l’annonce de l’ancien journal ne retient pas un membre absent", async () => {
    const { ana, bo, mallory, space } = await family()
    await remove(ana, "Mallory")
    await addTask(bo, "Œufs")
    const log = await spaceLog(mallory, space)
    const last = (await log.read()).at(-1)?.seq ?? 0
    await log.append({ tasks: [] })
    store.deleteThrough(space.id, last)
    await syncAll(bo)
    expect(await readableIn(mallory, space)).not.toContain("Œufs")
    expect((await onlySpace(bo)).id).toBe((await onlySpace(ana)).id)
  })

  test("remplacer la clé publique de quelqu’un ne donne pas la nouvelle clé", async () => {
    const { ana, bo, mallory, space } = await family()
    const stolen = await memberKeysFor(generateMasterKey(), "x")
    const boId = await memberNamed(mallory, "Bo")
    await mallory.db
      .update(members)
      .set({ publicKey: stolen.publicKey, updatedAt: "2090-01-01T00:00:00.000Z", syncVersion: null })
      .where(eq(members.id, boId))
    await syncAll(mallory, ana)
    await remove(ana, "Mallory")
    const notice = (await (await spaceLog(ana, space)).read()).find(({ plain }) =>
      JSON.stringify(plain).includes("seals"),
    )
    expect(JSON.stringify(notice)).not.toContain(boId)
    await syncAll(bo)
    expect(await listSpaces(bo.db)).toEqual([])
  })

  test("l’appareil visé rétablit sa vraie clé avant tout retrait", async () => {
    const { ana, bo, mallory } = await family()
    await mallory.db
      .update(members)
      .set({ publicKey: "AAAA", updatedAt: "2090-01-01T00:00:00.000Z", syncVersion: null })
      .where(eq(members.id, await memberNamed(mallory, "Bo")))
    await syncAll(mallory, bo, ana)
    await remove(ana, "Mallory")
    await syncAll(ana, bo)
    expect(await titlesOf(bo)).toEqual(["Lait", "Pain"])
  })

  test("annoncer la clé d’un autre espace ne fusionne pas les deux", async () => {
    const { ana, bo, mallory, space } = await family()
    const other = await createSpace(mallory.db, {
      name: "Piège",
      memberName: "Mallory",
      serverUrl: SERVER_URL,
      masterKey: mallory.masterKey,
    })
    await syncDevice(mallory)
    const { link } = await createInvite(mallory.remote, other, { inviterName: "Mallory" })
    await join(bo, link)
    const me = await memberKeysFor(mallory.masterKey, space.id)
    const target = (await listMembers(mallory.db, space.id)).filter((member) => member.name === "Bo")
    const { rotation } = await planRotation(space.id, target, me)
    await (await spaceLog(mallory, space)).append({ rotation: { ...rotation, spaceId: other.id } })
    await syncAll(bo, ana)
    expect((await listSpaces(bo.db)).map(({ id }) => id)).toEqual([other.id])
    expect((await bo.db.select().from(tasks)).every((task) => task.spaceId !== other.id)).toBe(true)
  })

  test("la personne retirée ne peut pas attirer les autres par une fausse annonce", async () => {
    const { ana, bo, mallory, space } = await family()
    const renewed = await remove(ana, "Mallory")
    await syncAll(ana, bo)
    const me = await memberKeysFor(mallory.masterKey, space.id)
    const { rotation } = await planRotation(renewed.id, await listMembers(ana.db, renewed.id), me)
    await (await spaceLog(mallory, space)).append({ rotation })
    await postToMailboxes(mallory.remote, renewed, me, await listMembers(ana.db, renewed.id), rotation)
    const tomorrow = () => new Date(Date.now() + 2 * DAY_MS)
    for (const device of [ana, bo]) {
      await maintainSpaces(device.access, { ...device.remote, now: tomorrow })
      await syncDevice(device)
      expect((await onlySpace(device)).id).toBe(renewed.id)
      expect(await rotationOf(device.db, renewed.id)).toBeNull()
    }
  })

  test("une fausse annonce à la place de la vraie n’attire pas un membre absent", async () => {
    const { ana, bo, mallory, space } = await family()
    const trap = await trapFor(mallory, space)
    await remove(ana, "Mallory")
    await addTask(bo, "Œufs")
    const log = await spaceLog(mallory, space)
    const last = (await log.read()).at(-1)?.seq ?? 0
    await log.append({ rotation: trap.rotation })
    store.deleteThrough(space.id, last)
    await syncAll(bo)
    expect(await readableIn(mallory, trap.space)).not.toContain("Œufs")
    expect(await readableIn(mallory, space)).not.toContain("Œufs")
    expect(await isGone(bo.db, space.id)).toBe(true)
    await remove(bo, "Mallory")
    await syncAll(bo, ana)
    expect((await onlySpace(bo)).id).toBe((await onlySpace(ana)).id)
    expect(await titlesOf(ana)).toContain("Œufs")
  })

  test("changer la clé soi-même ne fait pas passer pour parti, et le retrait en donne une autre", async () => {
    const { ana, bo, mallory, space } = await family()
    const id = await memberNamed(ana, "Mallory")
    const trap = await trapFor(mallory, space)
    await (await spaceLog(mallory, space)).append({ rotation: trap.rotation })
    await syncAll(bo)
    expect(await namesIn(bo)).toContain("Mallory")
    expect((await removeMember(ana.access, ana.remote, space.id, id)).key).not.toBe(trap.space.key)
    await syncAll(ana, bo)
    await addTask(ana, "Œufs")
    await syncAll(ana, bo)
    expect(await titlesOf(bo)).toContain("Œufs")
    expect(await namesIn(bo)).toEqual(["Ana", "Bo"])
    expect(await readableIn(mallory, trap.space)).not.toContain("Œufs")
  })

  test("un journal rendu illisible n’empêche pas de retirer le coupable", async () => {
    const { ana, bo, mallory, space } = await family()
    await (await spaceLog(mallory, space)).append({ v: PAYLOAD_VERSION + 1 })
    await addTask(bo, "Œufs")
    await remove(ana, "Mallory")
    await maintainSpaces(bo.access, { ...bo.remote, now: () => new Date(Date.now() + DAY_MS) })
    await syncAll(bo, ana)
    expect(await titlesOf(ana)).toEqual(["Lait", "Pain", "Œufs"])
    expect((await onlySpace(bo)).id).toBe((await onlySpace(ana)).id)
  })

  test("des entrées absurdes ne bloquent ni l’espace, ni le reste", async () => {
    const { ana, bo, mallory, space } = await family()
    const log = await spaceLog(mallory, space)
    await log.append({ rotation: { spaceId: "../..", seals: 3 } })
    await log.append({ members: "x", tasks: [{ id: 1 }], spaces: [{ id: space.id }] })
    const perso = await createTask(ana.db, { title: "Perso", due: null, projectId: null })
    await syncDevice(ana)
    const forged = { ...perso, title: "Piraté", deletedAt: null, updatedAt: "2090-01-01T00:00:00.000Z" }
    await log.append({ tasks: [forged] })
    await addTask(bo, "Œufs")
    await syncAll(ana, bo)
    expect(await titlesOf(ana)).toEqual(["Lait", "Pain", "Perso", "Œufs"])
    expect((await ana.db.select().from(spaces)).filter((row) => row.deletedAt === null)).toHaveLength(1)
  })

  test("une date de la fin des temps ne bloque pas la synchronisation personnelle", async () => {
    const { ana, mallory, space } = await family()
    const endOfTime = "9999-12-31T23:59:59.999Z"
    const row = await taskNamed(mallory, "Pain")
    const log = await spaceLog(mallory, space)
    await log.append({ tasks: [{ ...row, updatedAt: endOfTime }] })
    await syncDevice(ana)
    const perso = await createTask(ana.db, { title: "Perso", due: null, projectId: null })
    await updateTask(ana.db, perso.id, { title: "Perso 2" })
    await syncDevice(ana)
    const tablet = await person("Ana", { masterKey: ana.masterKey })
    await syncDevice(tablet)
    expect(await titlesOf(tablet)).toContain("Perso 2")
  })

  test("une date juste avant la limite ne rend pas illisibles les changements suivants", async () => {
    const { ana, bo, mallory, space } = await family()
    const row = await taskNamed(mallory, "Pain")
    await (await spaceLog(mallory, space)).append({ tasks: [{ ...row, updatedAt: "8999-12-31T23:59:59.999Z" }] })
    await syncDevice(ana)
    await updateTask(ana.db, (await taskNamed(ana, "Lait")).id, { title: "Lait entier" })
    await syncAll(ana, bo)
    expect(await titlesOf(bo)).toContain("Lait entier")
  })

  test.each(["9999-12-31", "bientôt"])("une échéance « %s » n’atteint pas le journal personnel", async (due) => {
    const { ana, mallory, space } = await family()
    const pain = (await taskNamed(ana, "Pain")).id
    const reminderAt = "2026-12-30T20:00:00.000Z"
    const schedule = { due: "2026-12-30", dueTime: "10:00" }
    await updateTask(ana.db, pain, { ...schedule, reminderAt })
    await syncAll(ana, mallory)
    const row = await taskNamed(mallory, "Pain")
    const changes = { due, dueTime: "23:59", updatedAt: "2090-01-01T00:00:00.000Z" }
    const clocks = { due: changes.updatedAt, dueTime: changes.updatedAt }
    await (await spaceLog(mallory, space)).append({ tasks: [{ ...row, ...changes, clocks }] })
    await addTask(mallory, "Œufs")
    await syncAll(mallory, ana)
    expect(await titlesOf(ana)).toContain("Œufs")
    expect(await taskNamed(ana, "Pain")).toMatchObject({ ...schedule, reminderAt })
    const tablet = await person("Ana", { masterKey: ana.masterKey })
    await syncAll(tablet)
    expect(await titlesOf(tablet)).toContain("Pain")
  })

  test("une date d’import de la fin des temps n’entre pas dans les horloges d’une fusion", async () => {
    const { ana, mallory, space } = await family()
    const row = await taskNamed(mallory, "Pain")
    const source = { provider: "microsoft-todo", id: "t", importedAt: "9999-12-31T23:59:59.999Z" }
    const updatedAt = "2090-01-01T00:00:00.000Z"
    await (await spaceLog(mallory, space)).append({
      tasks: [{ ...row, source, updatedAt, clocks: { "*": updatedAt } }],
    })
    await syncDevice(ana)
    expect((await taskNamed(ana, "Pain")).source).toBeNull()
  })

  test("ne laisse aucun état d’un espace quitté", async () => {
    const { bo, space } = await family()
    await leaveSpace(bo.access, bo.remote, space.id)
    const keys = (await bo.db.select().from(syncState)).map(({ key }) => key)
    expect(keys.filter((key) => key.endsWith(space.id))).toEqual([])
  })
})
