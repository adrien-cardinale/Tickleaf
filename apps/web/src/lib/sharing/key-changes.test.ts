import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import type { Space } from "@tickleaf/core"
import { generateMasterKey } from "../crypto/master-key"
import { seedUpdateClock } from "../services/clock"
import { appendToLog } from "../sync/sync-transport"
import {
  addTask,
  closeRelays,
  family,
  invite,
  join,
  namesIn,
  onlySpace,
  openRelay,
  type Person,
  person,
  relay,
  remove,
  spaceLog,
  syncAll,
  titlesOf,
} from "../test-support/family"
import { SERVER_URL, syncDevice } from "../test-support/space-devices"
import { isGone, listMembers, listSpaces, spaceVault } from "./index"
import { memberKeysFor } from "./member-keys"
import { planRotation } from "./rotation"

beforeEach(() => {
  seedUpdateClock(null)
  openRelay()
})

afterEach(() => {
  seedUpdateClock(null)
  closeRelays()
})

/** A change of key by someone who has the key of the space without being one of its members. */
async function foreignNotice() {
  const people = await family()
  const eve = await memberKeysFor(generateMasterKey(), people.space.id)
  const { rotation } = await planRotation(people.space.id, await listMembers(people.ana.db, people.space.id), eve)
  const log = await spaceLog(people.ana, people.space)
  return { ...people, log, rotation }
}

describe("journal plein", () => {
  /** Writes until the relay takes nothing more, not even what it reserves for a snapshot. */
  async function fill(by: Person, space: Space): Promise<void> {
    const config = { ...by.remote, serverUrl: SERVER_URL, vault: await spaceVault(space), access: by.access }
    for (const snapshot of [false, true]) {
      for (let size = 32_000; size > 0; ) {
        await appendToLog(config, "x".repeat(size), snapshot).catch(() => {
          size = Math.floor(size / 2)
        })
      }
    }
  }

  test("celui qui l’a rempli peut quand même être retiré, et les autres suivent", async () => {
    openRelay({ maxUserBytes: 100_000 })
    const { ana, bo, mallory, space } = await family()
    const absent = await person("Bo", { masterKey: bo.masterKey })
    await syncDevice(absent)
    await fill(mallory, space)
    await addTask(bo, "Œufs")
    await remove(ana, "Mallory")
    await syncAll(bo, ana, absent)
    for (const device of [ana, bo, absent]) {
      expect((await onlySpace(device)).id).not.toBe(space.id)
      expect(await namesIn(device)).toEqual(["Ana", "Bo"])
      expect(await titlesOf(device)).toEqual(["Lait", "Pain", "Œufs"])
    }
    expect(await syncDevice(mallory).then(() => listSpaces(mallory.db))).toEqual([])
  })

  test("deux membres qui le ferment en même temps suivent la même annonce", async () => {
    openRelay({ maxUserBytes: 100_000 })
    const { ana, bo, mallory, space } = await family()
    await fill(mallory, space)
    await Promise.all([remove(ana, "Mallory"), remove(bo, "Mallory")])
    await syncAll(ana, bo)
    expect((await onlySpace(bo)).id).toBe((await onlySpace(ana)).id)
    expect(await namesIn(bo)).toEqual(["Ana", "Bo"])
  })
})

describe("changement de clé par quelqu’un qui n’est pas membre", () => {
  test("ne ferme pas le journal : chacun continue, et un nouveau venu peut rejoindre", async () => {
    const { ana, bo, mallory, space, log, rotation } = await foreignNotice()
    await log.append({ rotation })
    await addTask(bo, "Œufs")
    await syncAll(ana, bo, mallory)
    for (const device of [ana, bo, mallory]) {
      expect((await onlySpace(device)).id).toBe(space.id)
      expect(await titlesOf(device)).toEqual(["Lait", "Pain", "Œufs"])
    }
    const zed = await person("Zed")
    await join(zed, (await invite(ana)).link)
    expect(await titlesOf(zed)).toEqual(["Lait", "Pain", "Œufs"])
  })

  test("n’empêche pas un vrai changement de clé ensuite", async () => {
    const { ana, bo, log, rotation } = await foreignNotice()
    await log.append({ rotation })
    await remove(ana, "Mallory")
    await syncAll(bo, ana)
    expect((await onlySpace(bo)).id).toBe((await onlySpace(ana)).id)
    expect((await onlySpace(bo)).id).not.toBe(rotation.spaceId)
  })

  test("dans un journal coupé, l’espace s’arrête : la vraie annonce a pu être effacée, puis reprend avec elle", async () => {
    const { ana, bo, space, log, rotation } = await foreignNotice()
    await addTask(bo, "Œufs")
    await log.append({ tasks: [] })
    const last = await log.append({ rotation })
    relay.store.deleteThrough(space.id, last - 1)
    await syncDevice(bo)
    expect(await isGone(bo.db, space.id)).toBe(true)
    expect(await titlesOf(bo)).toContain("Œufs")
    await remove(ana, "Mallory")
    await syncAll(bo)
    expect((await onlySpace(bo)).id).toBe((await onlySpace(ana)).id)
  })

  test("dans un journal coupé, l’annonce d’un membre dans les boîtes privées l’emporte", async () => {
    const { ana, bo, mallory, space, log, rotation } = await foreignNotice()
    await remove(ana, "Mallory")
    await addTask(bo, "Œufs")
    const last = await log.append({ rotation })
    relay.store.deleteThrough(space.id, last - 1)
    await syncAll(bo, ana, mallory)
    expect((await onlySpace(bo)).id).toBe((await onlySpace(ana)).id)
    expect(await titlesOf(ana)).toContain("Œufs")
  })
})
