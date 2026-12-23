import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { type Db, tasks } from "@tickleaf/db"
import { deriveVault, type Vault } from "../crypto/envelope"
import { generateMasterKey } from "../crypto/master-key"
import { nowIso, seedUpdateClock } from "../services/clock"
import { createTask, updateTask } from "../services/tasks"
import { clearCut, isCut } from "../sharing/rotation-notice"
import { createMemoryDb, serialAccess } from "../test-support/memory-db"
import { joinSpace, newTestSpace, openTestRelay, type TestRelay, type TestSpace } from "../test-support/sync-relay"
import { createSyncEngine, type SyncEngine, type SyncEngineOptions } from "./sync-engine"
import type { FetchLike } from "./sync-transport"

const SERVER_URL = "https://tickleaf.test"
const TIMEOUT_MS = 30_000

let relay: TestRelay
let space: TestSpace
const engines: SyncEngine[] = []

type Device = { db: Db; vault: Vault; engine: SyncEngine }

async function openDevice(options: Partial<SyncEngineOptions> = {}, joined = [space]): Promise<Device> {
  const db = await createMemoryDb()
  const vault = await deriveVault(generateMasterKey())
  for (const each of joined) await joinSpace(db, each)
  const engine = createSyncEngine({
    access: serialAccess(db),
    fetch: relay.fetch,
    personal: () => ({ serverUrl: SERVER_URL, vault }),
    upkeep: { settle: async () => [], maintain: async () => [] },
    onData: () => undefined,
    onAttachments: () => undefined,
    onStatus: () => undefined,
    ...options,
  })
  engines.push(engine)
  return { db, vault, engine }
}

async function shareTask(db: Db, title: string, spaceId = space.row.id): Promise<string> {
  const id = crypto.randomUUID()
  const now = nowIso()
  await db.insert(tasks).values({ id, title, spaceId, createdAt: now, updatedAt: now })
  return id
}

async function titlesOf(db: Db): Promise<string[]> {
  return (await db.select().from(tasks)).map(({ title }) => title).sort()
}

async function until(condition: () => Promise<boolean> | boolean, timeoutMs = 10_000): Promise<number> {
  const startedAt = performance.now()
  while (!(await condition())) {
    if (performance.now() - startedAt > timeoutMs) throw new Error("condition jamais remplie")
    await Bun.sleep(5)
  }
  return performance.now() - startedAt
}

const isHeld = ({ path }: { path: string }) => path.includes("wait=")

beforeEach(async () => {
  seedUpdateClock(null)
  relay = openTestRelay()
  space = await newTestSpace(SERVER_URL)
})
afterEach(async () => {
  await Promise.all(engines.splice(0).map((engine) => engine.stop()))
  seedUpdateClock(null)
  relay.store.close()
})

describe("temps réel", () => {
  test(
    "un proche voit un changement partagé en moins de deux secondes, sans requêtes en boucle",
    async () => {
      const alice = await openDevice()
      const bob = await openDevice()
      const id = await shareTask(alice.db, "Pain")
      await alice.engine.syncAll()
      await bob.engine.syncAll()
      alice.engine.watch()
      bob.engine.watch()
      await until(() => relay.requests.filter(isHeld).length >= 4)

      await updateTask(alice.db, id, { title: "Pain noir" })
      alice.engine.pushSoon()
      expect(await until(async () => (await titlesOf(bob.db)).includes("Pain noir"))).toBeLessThan(2000)
      await updateTask(bob.db, id, { title: "Pain blanc" })
      bob.engine.pushSoon()
      expect(await until(async () => (await titlesOf(alice.db)).includes("Pain blanc"))).toBeLessThan(2000)

      await Bun.sleep(300)
      const asked = relay.requests.length
      await Bun.sleep(700)
      expect(relay.requests.length - asked).toBeLessThanOrEqual(2)
    },
    TIMEOUT_MS,
  )

  test(
    "après son propre changement, l'écoute reprend aussitôt",
    async () => {
      // The answer to the held request comes once this device already knows the entry that woke it: its own.
      const slow: FetchLike = async (url, init) => {
        const response = await relay.fetch(url, init)
        if (url.includes("wait=")) await Bun.sleep(300)
        return response
      }
      const alice = await openDevice({ fetch: slow })
      const bob = await openDevice()
      await shareTask(alice.db, "Pain")
      await alice.engine.syncAll()
      await bob.engine.syncAll()
      alice.engine.watch()
      await until(() => relay.requests.filter(isHeld).length >= 1)
      await Bun.sleep(100)
      await shareTask(alice.db, "D'Alice")
      await alice.engine.syncLog(space.row.id)
      await Bun.sleep(500)
      await shareTask(bob.db, "De Bob")
      await bob.engine.syncLog(space.row.id)
      expect(await until(async () => (await titlesOf(alice.db)).includes("De Bob"))).toBeLessThan(2000)
    },
    TIMEOUT_MS,
  )

  test(
    "un groupe suivi avant son premier envoi est écouté dès que son journal existe",
    async () => {
      const alice = await openDevice()
      const bob = await openDevice()
      alice.engine.watch()
      await until(() => relay.requests.filter(isHeld).length >= 1)
      await Bun.sleep(200)
      await shareTask(alice.db, "Pain")
      await alice.engine.syncLog(space.row.id)
      await bob.engine.syncAll()
      await shareTask(bob.db, "De Bob")
      await bob.engine.syncLog(space.row.id)
      expect(await until(async () => (await titlesOf(alice.db)).includes("De Bob"), 20_000)).toBeLessThan(4000)
    },
    TIMEOUT_MS,
  )

  test(
    "un relais qui ne sait pas attendre est interrogé de temps en temps",
    async () => {
      const oldRelay: FetchLike = async (url, init) => {
        const response = await relay.fetch(url.replace(/&wait=[\d.]+/, ""), init)
        if (init.method === "POST" || !url.includes("/log")) return response
        const { wait: _, ...page } = await response.json()
        return Response.json(page)
      }
      const liveTimings = { pollMs: 100, idleMs: 10 }
      const alice = await openDevice({ fetch: oldRelay })
      const bob = await openDevice({ fetch: oldRelay, liveTimings })
      await shareTask(alice.db, "Pain")
      await alice.engine.syncAll()
      await bob.engine.syncAll()
      bob.engine.watch()
      await shareTask(alice.db, "Lait")
      await alice.engine.syncAll()
      await until(async () => (await titlesOf(bob.db)).length === 2)
      const asked = relay.requests.length
      await Bun.sleep(500)
      expect(relay.requests.length - asked).toBeLessThanOrEqual(12)
    },
    TIMEOUT_MS,
  )

  test(
    "avec plus de journaux que de requêtes retenues, chacun a son tour",
    async () => {
      const others = await Promise.all(Array.from({ length: 6 }, () => newTestSpace(SERVER_URL)))
      const all = [space, ...others]
      const alice = await openDevice({}, all)
      const bob = await openDevice({ liveTimings: { sharedHoldSeconds: 1, idleMs: 10 } }, all)
      for (const { row } of all) await shareTask(alice.db, "Un", row.id)
      await alice.engine.syncAll()
      await bob.engine.syncAll()
      bob.engine.watch()
      for (const { row } of all) await shareTask(alice.db, "Deux", row.id)
      await alice.engine.syncAll()
      await until(async () => (await titlesOf(bob.db)).length === all.length * 2)
    },
    TIMEOUT_MS,
  )

  test("une panne espace les essais au lieu de marteler le relais", async () => {
    let attempts = 0
    const down: FetchLike = () => {
      attempts += 1
      return Promise.reject(new Error("injoignable"))
    }
    const alice = await openDevice({ fetch: down, liveTimings: { firstRetryMs: 100, idleMs: 5 } })
    alice.engine.watch()
    await Bun.sleep(600)
    expect(attempts).toBeGreaterThan(2)
    expect(attempts).toBeLessThanOrEqual(8)
  })

  test("s'arrête net quand l'application passe en arrière-plan", async () => {
    const alice = await openDevice()
    await shareTask(alice.db, "Pain")
    await alice.engine.syncAll()
    alice.engine.watch()
    await until(() => relay.requests.some(isHeld))
    alice.engine.unwatch()
    await Bun.sleep(100)
    const asked = relay.requests.length
    await Bun.sleep(200)
    expect(relay.requests.length).toBe(asked)
  })
})

describe("journaux indépendants", () => {
  test("un espace en panne laisse passer les autres, et chacun a son état", async () => {
    const elsewhere = await newTestSpace("https://en-panne.test")
    const fetch: FetchLike = (url, init) =>
      url.startsWith(SERVER_URL) ? relay.fetch(url, init) : Promise.reject(new Error("injoignable"))
    const alice = await openDevice({ fetch }, [space, elsewhere])
    await shareTask(alice.db, "Pain")
    await createTask(alice.db, { title: "Personnelle", due: null, projectId: null })
    expect((await alice.engine.syncAll()).ok).toBe(false)
    expect(alice.engine.statusOf(null).state).toBe("idle")
    expect(alice.engine.statusOf(space.row.id).state).toBe("idle")
    expect(alice.engine.statusOf(elsewhere.row.id).state).toBe("offline")
    expect(relay.store.status(space.row.id).lastSeq).toBe(1)
    expect(relay.store.status(alice.vault.credentials.userId).lastSeq).toBe(1)
  })

  test("un espace lent ne retient pas les autres", async () => {
    const slow = await newTestSpace("https://lent.test")
    const answer = Promise.withResolvers<void>()
    const fetch: FetchLike = async (url, init) => {
      if (!url.startsWith(SERVER_URL)) await answer.promise
      return relay.fetch(url, init)
    }
    const alice = await openDevice({ fetch }, [space, slow])
    await shareTask(alice.db, "Pain")
    const all = alice.engine.syncAll()
    await until(() => relay.store.status(space.row.id).lastSeq === 1)
    expect(alice.engine.statusOf(slow.row.id).state).toBe("syncing")
    answer.resolve()
    expect((await all).ok).toBe(true)
  })

  test("un changement fait pendant une synchronisation repart de lui-même", async () => {
    let edited = false
    const fetch: FetchLike = async (url, init) => {
      const response = await relay.fetch(url, init)
      if (init.method === "POST" && !edited) {
        edited = true
        await shareTask(alice.db, "Pendant")
      }
      return response
    }
    const alice = await openDevice({ fetch, pushDelays: { personalMs: 20, sharedMs: 20 } })
    await shareTask(alice.db, "Avant")
    await alice.engine.syncLog(space.row.id)
    await until(() => relay.store.status(space.row.id).lastSeq === 2)
  })

  test("avant de quitter un espace, le dernier changement part même si un passage était en cours", async () => {
    const entered = Promise.withResolvers<void>()
    const answer = Promise.withResolvers<void>()
    const fetch: FetchLike = async (url, init) => {
      const response = await relay.fetch(url, init)
      if (init.method === "POST") {
        entered.resolve()
        await answer.promise
      }
      return response
    }
    const alice = await openDevice({ fetch })
    await shareTask(alice.db, "Avant")
    const running = alice.engine.syncLog(space.row.id)
    await entered.promise
    await shareTask(alice.db, "Dernière minute")
    const last = alice.engine.remote().syncSpace?.(space.row.id)
    answer.resolve()
    await Promise.all([running, last])
    expect(relay.store.status(space.row.id).lastSeq).toBe(2)
  })

  test("l'application servie par son relais l'annonce au partage par son adresse complète", async () => {
    const vault = await deriveVault(generateMasterKey())
    const page = Object.getOwnPropertyDescriptor(globalThis, "location")
    Object.defineProperty(globalThis, "location", { value: new URL(SERVER_URL), configurable: true })
    try {
      const { engine } = await openDevice({ personal: () => ({ serverUrl: "", vault }) })
      expect(engine.remote().personal).toEqual({ serverUrl: SERVER_URL, vault })
    } finally {
      if (page) Object.defineProperty(globalThis, "location", page)
      else Reflect.deleteProperty(globalThis, "location")
    }
  })

  test("hors ligne, une action de partage est prévenue de l'échec", async () => {
    const alice = await openDevice({ fetch: () => Promise.reject(new Error("coupure")) })
    await expect(alice.engine.remote().syncSpace?.(space.row.id)).rejects.toThrow()
  })

  test("les espaces ouverts par l'entretien sont lus aussitôt, et les écrans prévenus", async () => {
    const next = await newTestSpace(SERVER_URL)
    const bob = await openDevice({}, [next])
    await shareTask(bob.db, "Déjà là", next.row.id)
    await bob.engine.syncAll()
    let opened = false
    const settle = async () => {
      if (opened) return []
      opened = true
      await joinSpace(alice.db, next)
      return [next.row.id]
    }
    let refreshed = 0
    const onData = () => {
      refreshed += 1
    }
    const alice = await openDevice({ onData, upkeep: { settle, maintain: async () => [] } })
    await alice.engine.syncLog(null)
    expect(await titlesOf(alice.db)).toEqual(["Déjà là"])
    expect(refreshed).toBe(2)
    await alice.engine.syncLog(null)
    expect(refreshed).toBe(2)
  })

  test("un journal raccourci attend l'entretien, puis reçoit les changements", async () => {
    const bob = await openDevice()
    for (const title of ["Un", "Deux", "Trois"]) {
      await shareTask(bob.db, title)
      await bob.engine.syncLog(space.row.id)
    }
    relay.store.deleteThrough(space.row.id, 2)
    let checks = 0
    const maintain = async () => {
      checks += 1
      if (!(await isCut(alice.db, space.row.id))) return []
      expect(relay.store.status(space.row.id).lastSeq).toBe(3)
      await clearCut(alice.db, space.row.id)
      return [space.row.id]
    }
    const alice = await openDevice({ upkeep: { settle: async () => [], maintain } })
    await shareTask(alice.db, "D'Alice")
    await alice.engine.syncLog(space.row.id)
    expect(checks).toBe(1)
    expect(relay.store.status(space.row.id).lastSeq).toBe(4)
  })
})
