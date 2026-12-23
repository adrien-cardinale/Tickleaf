import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import type { Space } from "@tickleaf/core"
import { seedUpdateClock } from "../services/clock"
import { PAYLOAD_VERSION } from "../sync/sync-schemas"
import {
  addTask,
  closeRelays,
  family,
  namesIn,
  onlySpace,
  openRelay,
  type Person,
  relay,
  remove,
  spaceLog,
  syncAll,
  titlesOf,
} from "../test-support/family"
import { leaveSpace, listSpaces, UnsentChangesError } from "./index"

beforeEach(() => {
  seedUpdateClock(null)
  openRelay()
})

afterEach(() => {
  seedUpdateClock(null)
  closeRelays()
})

describe("quitter un groupe dont le journal ne marche plus", () => {
  /** An entry that no device reads: nothing goes in or out of the space any more. */
  async function block(by: Person, space: Space): Promise<void> {
    await (await spaceLog(by, space)).append({ v: PAYLOAD_VERSION + 1 })
  }

  test("prévient que des changements seront perdus, puis laisse partir", async () => {
    const { ana, bo, mallory, space } = await family()
    await block(mallory, space)
    await addTask(bo, "Œufs")
    await expect(leaveSpace(bo.access, bo.remote, space.id)).rejects.toBeInstanceOf(UnsentChangesError)
    expect((await onlySpace(bo)).id).toBe(space.id)
    expect(await titlesOf(bo)).toContain("Œufs")
    await leaveSpace(bo.access, bo.remote, space.id, { losingChanges: true })
    await syncAll(bo, ana)
    expect(await listSpaces(bo.db)).toEqual([])
    expect(await titlesOf(bo)).toEqual([])
    expect(await titlesOf(ana)).toEqual(["Lait", "Pain"])
  })

  test("ne demande rien quand il n’y a rien à perdre", async () => {
    const { bo, mallory, space } = await family()
    await block(mallory, space)
    await leaveSpace(bo.access, bo.remote, space.id)
    expect(await listSpaces(bo.db)).toEqual([])
  })

  test("un journal plein annonce encore le départ", async () => {
    openRelay({ maxUserBytes: 100_000 })
    const { ana, bo, mallory, space } = await family()
    const log = await spaceLog(mallory, space)
    for (let size = 32_000; size > 0; ) {
      await log.append({ junk: "x".repeat(size) }).catch(() => {
        size = Math.floor(size / 2)
      })
    }
    await leaveSpace(bo.access, bo.remote, space.id)
    await syncAll(ana)
    expect(await namesIn(ana)).toEqual(["Ana", "Mallory"])
  })

  test("après un changement de clé manqué, les derniers changements et le départ arrivent dans le nouveau journal", async () => {
    const { ana, bo, space } = await family()
    await remove(ana, "Mallory")
    await addTask(bo, "Œufs")
    await leaveSpace(bo.access, bo.remote, space.id)
    await syncAll(ana)
    expect(await titlesOf(ana)).toEqual(["Lait", "Pain", "Œufs"])
    expect(await namesIn(ana)).toEqual(["Ana"])
  })

  test("sans connexion, rien ne change, même en acceptant de perdre", async () => {
    const { bo, space } = await family()
    await addTask(bo, "Œufs")
    bo.fetch = () => Promise.reject(new Error("coupure"))
    await expect(leaveSpace(bo.access, bo.remote, space.id, { losingChanges: true })).rejects.not.toBeInstanceOf(
      UnsentChangesError,
    )
    bo.fetch = relay.fetch
    expect((await onlySpace(bo)).id).toBe(space.id)
    expect(await titlesOf(bo)).toContain("Œufs")
  })
})
