import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { createProject } from "../services/projects"
import {
  closeRelays,
  family,
  invite,
  memberNamed,
  onlySpace,
  openRelay,
  type Person,
  person,
  remove,
  syncAll,
} from "../test-support/family"
import { syncDevice } from "../test-support/space-devices"
import {
  acceptInvite,
  inviteToSpace,
  leaveSpace,
  listInvites,
  listMembers,
  removeMember,
  shareProject,
  syncToLatest,
  turnOffInvite,
  updateOwnMember,
} from "./index"

beforeEach(() => openRelay())
afterEach(() => closeRelays())

/** Two people went while Bo was away: Bo is two keys behind. */
async function twoKeysBehind() {
  const group = await family()
  const { ana, bo, mallory } = group
  const dan = await person("Dan")
  await acceptInvite(dan.access, dan.remote, (await invite(ana)).link, "Dan")
  await syncAll(dan, ana, bo, mallory)
  await remove(ana, "Mallory")
  await syncDevice(ana)
  await remove(ana, "Dan")
  await syncDevice(ana)
  return group
}

function inviteFrom({ access, remote, engine }: Person, spaceId: string) {
  return inviteToSpace(access, remote, engine.syncLog, spaceId)
}

async function joinWith(link: string) {
  const eve = await person("Eve")
  const space = await acceptInvite(eve.access, eve.remote, link, "Eve")
  await syncDevice(eve)
  return { eve, space }
}

describe("espace dont la clé a changé", () => {
  test("un lien créé avec deux clés de retard ouvre le groupe, et figure dans la liste", async () => {
    const { ana, bo, space } = await twoKeysBehind()
    const created = await inviteFrom(bo, space.id)
    const current = await onlySpace(ana)
    expect(created.spaceId).toBe(current.id)
    expect((await onlySpace(bo)).id).toBe(current.id)
    expect((await listInvites(bo.remote, current)).map(({ id }) => id)).toEqual([created.id])
    expect((await joinWith(created.link)).space.id).toBe(current.id)
  })

  test("un lien créé pendant que la clé change est remplacé par un autre", async () => {
    const { ana, bo, space } = await family()
    const { fetch } = bo
    let changed = false
    bo.fetch = async (url, init) => {
      const response = await fetch(url, init)
      if (!changed && typeof init.body === "string" && init.body.includes("invitation")) {
        changed = true
        await remove(ana, "Mallory")
        await syncDevice(ana)
      }
      return response
    }
    const created = await inviteFrom(bo, space.id)
    expect(changed).toBe(true)
    expect(created.spaceId).toBe((await onlySpace(ana)).id)
    expect(await listInvites(bo.remote, space)).toEqual([])
    expect((await joinWith(created.link)).space.id).toBe(created.spaceId)
  })

  test("sans connexion, aucun lien n’est promis", async () => {
    const { bo, space } = await family()
    bo.fetch = () => Promise.reject(new TypeError("offline"))
    await expect(inviteFrom(bo, space.id)).rejects.toThrow()
  })

  test("la synchronisation rend l’espace tel qu’il est après", async () => {
    const { ana, bo, space } = await twoKeysBehind()
    const latest = await syncToLatest(bo.access, bo.engine.syncLog, space.id)
    expect(latest.id).toBe((await onlySpace(ana)).id)
  })

  test("un ancien identifiant désigne toujours le groupe : partager, se renommer, retirer, partir", async () => {
    const { ana, bo, space } = await twoKeysBehind()
    await syncAll(bo)
    const current = await onlySpace(bo)
    const project = await createProject(bo.db, "Vacances")
    expect((await shareProject(bo.db, project.id, space.id)).spaceId).toBe(current.id)
    await updateOwnMember(bo.db, space.id, { name: "Bobby" })
    await syncAll(bo, ana)
    expect((await listMembers(ana.db, current.id)).map(({ name }) => name).sort()).toEqual(["Ana", "Bobby"])

    const { link } = await inviteFrom(bo, space.id)
    await joinWith(link)
    await syncAll(bo, ana)
    await removeMember(ana.access, ana.remote, space.id, await memberNamed(ana, "Eve"))
    await syncAll(ana, bo)
    expect((await listMembers(bo.db, (await onlySpace(bo)).id)).map(({ name }) => name).sort()).toEqual([
      "Ana",
      "Bobby",
    ])
    await leaveSpace(bo.access, bo.remote, space.id)
    await syncAll(ana)
    expect((await listMembers(ana.db, (await onlySpace(ana)).id)).map(({ name }) => name)).toEqual(["Ana"])
  })

  test("un lien se désactive avec l’identifiant qu’avait gardé l’écran", async () => {
    const { bo, space } = await twoKeysBehind()
    const { id, link } = await inviteFrom(bo, space.id)
    await turnOffInvite(bo.access, bo.remote, space.id, id)
    expect(await listInvites(bo.remote, await onlySpace(bo))).toEqual([])
    await expect(joinWith(link)).rejects.toThrow()
  })
})
