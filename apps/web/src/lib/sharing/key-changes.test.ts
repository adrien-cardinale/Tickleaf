import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import type { Space } from "@tickleaf/core"
import { generateMasterKey } from "../crypto/master-key"
import { seedUpdateClock } from "../services/clock"
import { appendToLog, type FetchLike } from "../sync/sync-transport"
import {
  addTask,
  closeRelays,
  family,
  invite,
  join,
  memberNamed,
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
import { readableIn, SERVER_URL, syncDevice } from "../test-support/space-devices"
import { isGone, leaveSpace, listMembers, listSpaces, removeMember, spaceVault } from "./index"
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

describe("clé changée après un départ", () => {
  test("le premier appareil qui voit le départ change la clé, sans que personne n’y pense", async () => {
    const { ana, bo, mallory, space } = await family()
    await leaveSpace(mallory.access, mallory.remote, space.id)
    await syncAll(ana, bo)
    const renewed = await onlySpace(ana)
    expect(renewed.id).not.toBe(space.id)
    expect((await onlySpace(bo)).id).toBe(renewed.id)
    await addTask(bo, "Œufs")
    await syncAll(bo, ana)
    expect(await titlesOf(ana)).toEqual(["Lait", "Pain", "Œufs"])
    expect(await readableIn(mallory, space)).not.toContain("Œufs")
    // Once is enough.
    await syncAll(ana, bo)
    expect((await onlySpace(ana)).id).toBe(renewed.id)
  })

  test("en direct aussi : la réception du départ suffit", async () => {
    const { ana, mallory, space } = await family()
    await leaveSpace(mallory.access, mallory.remote, space.id)
    await ana.engine.syncLog(space.id)
    expect((await onlySpace(ana)).id).not.toBe(space.id)
  })

  test("deux appareils qui le font au même moment gardent une seule clé, et toutes les tâches", async () => {
    const { ana, bo, mallory, space } = await family()
    const tablet = await person("Ana", { masterKey: ana.masterKey })
    await syncDevice(tablet)
    await leaveSpace(mallory.access, mallory.remote, space.id)
    await addTask(ana, "De Ana")
    await addTask(bo, "De Bo")
    await Promise.all([syncDevice(ana), syncDevice(bo), syncDevice(tablet)])
    await syncAll(ana, bo, tablet)
    const { id } = await onlySpace(ana)
    expect(id).not.toBe(space.id)
    for (const device of [ana, bo, tablet]) {
      expect((await onlySpace(device)).id).toBe(id)
      expect(await titlesOf(device)).toEqual(["De Ana", "De Bo", "Lait", "Pain"])
      expect(await namesIn(device)).toEqual(["Ana", "Bo"])
    }
  })

  test("un départ croisé par un retrait donne encore une autre clé", async () => {
    const { ana, bo, mallory, space } = await family()
    const zed = await person("Zed")
    await join(zed, (await invite(ana)).link)
    await syncAll(ana, bo, zed)
    // Ana prepares the new key for Bo too, who leaves before she announces it.
    let hasLeft = false
    const slow: FetchLike = async (url, init) => {
      const isNotice = init.method === "POST" && JSON.stringify(init.headers).includes(space.id)
      if (isNotice && !hasLeft) {
        hasLeft = true
        await leaveSpace(bo.access, bo.remote, space.id)
      }
      return relay.fetch(url, init)
    }
    const first = await removeMember(
      ana.access,
      { ...ana.remote, fetch: slow },
      space.id,
      await memberNamed(ana, "Mallory"),
    )
    expect(hasLeft).toBe(true)
    await syncAll(zed, ana)
    expect((await onlySpace(ana)).id).not.toBe(first.id)
    expect((await onlySpace(zed)).id).toBe((await onlySpace(ana)).id)
    expect(await namesIn(ana)).toEqual(["Ana", "Zed"])
    expect(await syncDevice(mallory).then(() => listSpaces(mallory.db))).toEqual([])
  })

  test("une coupure pendant le changement n’empêche pas la synchronisation suivante de le refaire", async () => {
    const { ana, mallory, space } = await family()
    await leaveSpace(mallory.access, mallory.remote, space.id)
    ana.fetch = async (url, init) => {
      if (init.method === "POST") throw new Error("coupure")
      return relay.fetch(url, init)
    }
    await syncDevice(ana)
    expect((await onlySpace(ana)).id).toBe(space.id)
    ana.fetch = relay.fetch
    await syncDevice(ana)
    expect((await onlySpace(ana)).id).not.toBe(space.id)
  })

  test("un relais qui refuse le nouveau journal ne change rien, et n’est pas harcelé", async () => {
    const { ana, mallory, space } = await family()
    await leaveSpace(mallory.access, mallory.remote, space.id)
    let refused = 0
    ana.fetch = async (url, init) => {
      if (init.method !== "POST" || JSON.stringify(init.headers).includes(space.id)) return relay.fetch(url, init)
      refused += 1
      return new Response("{}", { status: 403 })
    }
    await syncDevice(ana)
    const once = refused
    expect(once).toBeGreaterThan(0)
    await syncDevice(ana)
    expect((await onlySpace(ana)).id).toBe(space.id)
    expect(refused).toBe(once)
    expect(await titlesOf(ana)).toEqual(["Lait", "Pain"])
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
