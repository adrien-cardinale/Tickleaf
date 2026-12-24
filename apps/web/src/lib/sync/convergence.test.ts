import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { clockOf, NEVER } from "@tickleaf/core"
import { type Db, tasks } from "@tickleaf/db"
import { asc, eq } from "@tickleaf/db/orm"
import { createApi } from "../../../../server/src/app"
import { openStore, type Store } from "../../../../server/src/store"
import { deriveVault } from "../crypto/envelope"
import { generateMasterKey } from "../crypto/master-key"
import { seedUpdateClock } from "../services/clock"
import { createMemoryDb, directAccess } from "../test-support/memory-db"
import { applyPayload, legacyClock } from "./sync-apply"
import { type FetchLike, synchronize } from "./sync-client"
import { type MergeableRow, pickFields } from "./sync-merge"
import { decodePayload } from "./sync-payload"
import { type SyncPayload, taskRowSchema } from "./sync-schemas"
import { countPendingRows, fieldsOf, SYNC_TABLES } from "./sync-tables"

const TASKS = SYNC_TABLES[2]
const FIELDS = fieldsOf(TASKS, null)
// Generous, for a busy machine: both tests take about two seconds on an idle one.
const TIMEOUT_MS = 60_000
const START = Date.parse("2026-03-01T08:00:00.000Z")

type Random = () => number
type Edit = Partial<typeof tasks.$inferInsert>

function seeded(seed: number): Random {
  let state = seed
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state)
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296
  }
}

function pickOne<Item>(random: Random, items: readonly Item[]): Item {
  const item = items[Math.floor(random() * items.length)]
  if (item === undefined) throw new Error("liste vide")
  return item
}

function shuffled<Item>(random: Random, items: readonly Item[]): Item[] {
  return items
    .map((item) => ({ item, rank: random() }))
    .sort((left, right) => left.rank - right.rank)
    .map(({ item }) => item)
}

// Coarse on purpose: devices often write at the very same instant.
const CLOCK_TICK = 1000
const timeAt = (step: number, skew = 0) => START + Math.floor(step / 8) * CLOCK_TICK + skew

const iso = (time: number) => new Date(time).toISOString()

const EDITS: ((random: Random) => Edit)[] = [
  (random) => ({ title: `Titre ${Math.floor(random() * 5)}` }),
  (random) => ({ description: `Texte ${Math.floor(random() * 5)}` }),
  (random) => ({ priority: pickOne(random, [1, 2, 3, 4] as const) }),
  (random) => ({ labels: shuffled(random, ["école", "courses"]).slice(0, Math.floor(random() * 3)) }),
  (random) => ({ recurrence: random() < 0.5 ? null : { unit: "week", interval: 1 + Math.floor(random() * 3) } }),
  (random) => ({ due: random() < 0.3 ? null : `2026-03-0${1 + Math.floor(random() * 9)}`, position: 3 }),
  (random) => ({ completedAt: random() < 0.5 ? null : iso(START) }),
  (random) => ({ deletedAt: random() < 0.5 ? null : iso(START) }),
]

const TIME_EDITS: ((random: Random) => Edit)[] = [
  () => ({ dueTime: "14:30", dueTimeZone: "Europe/Zurich" }),
  () => ({ dueTime: null, dueTimeZone: null }),
  () => ({ dueTime: "09:00" }),
]

/** Reference: for each field, the write with the newest clock, whatever the device and the order. */
function createReference() {
  const winners = new Map<string, { clock: string; value: string }>()
  return {
    record(id: string, field: string, clock: string, value: unknown) {
      const key = `${id}/${field}`
      const text = JSON.stringify(value ?? null)
      const known = winners.get(key)
      if (!known || clock > known.clock || (clock === known.clock && text > known.value))
        winners.set(key, { clock, value: text })
    },
    valueOf: (id: string, field: string) => winners.get(`${id}/${field}`),
  }
}

async function readRows(db: Db): Promise<(typeof tasks.$inferSelect)[]> {
  return db.select().from(tasks).orderBy(asc(tasks.id))
}

function contentOf(rows: (typeof tasks.$inferSelect)[]) {
  return rows.map((row) => ({
    id: row.id,
    createdAt: row.createdAt,
    values: FIELDS.map((field) => (row as MergeableRow)[field]),
    clocks: Object.fromEntries(FIELDS.map((field) => [field, clockOf(row, field)])),
  }))
}

function payloadOf(row: MergeableRow): SyncPayload {
  const decoded = decodePayload(JSON.parse(JSON.stringify({ v: 12, tasks: [pickFields(row, FIELDS)] })))
  if (decoded.kind !== "ok") throw new Error("envoi illisible")
  return decoded.payload
}

function legacyPayload(random: Random, id: string, time: number): SyncPayload {
  const updatedAt = iso(time)
  const full = taskRowSchema.parse({
    id,
    title: `Ancien ${Math.floor(random() * 3)}`,
    description: "",
    due: null,
    priority: 2,
    projectId: null,
    position: 1,
    completedAt: null,
    createdAt: iso(START),
    updatedAt,
    deletedAt: random() < 0.3 ? updatedAt : null,
  })
  const { clocks: _, labels: __, links: ___, assigneeId: ____, source: _____, ...legacy } = full
  const decoded = decodePayload({ v: 11, tasks: [legacy] })
  if (decoded.kind !== "ok") throw new Error("envoi illisible")
  return decoded.payload
}

beforeEach(() => seedUpdateClock(null))
afterEach(() => seedUpdateClock(null))

describe("convergence champ par champ", () => {
  test(
    "ordre, doublons et retards quelconques donnent le même résultat, celui de la dernière écriture",
    async () => {
      for (let seed = 1; seed <= 6; seed += 1) {
        const random = seeded(seed)
        const reference = createReference()
        const devices = await Promise.all(Array.from({ length: 5 }, () => createMemoryDb()))
        const skews = devices.map(() => Math.floor(random() * 8) * CLOCK_TICK)
        const ids = ["a", "b", "c"]
        const sent: { payload: SyncPayload; seq: number }[] = []

        for (const id of ids) {
          const row = { id, title: "Neuf", createdAt: iso(START), updatedAt: iso(START), position: 0 }
          for (const db of devices) await db.insert(tasks).values(row)
          const [first] = await (devices[0] as Db).select().from(tasks).where(eq(tasks.id, id))
          for (const field of FIELDS) reference.record(id, field, iso(START), (first as MergeableRow)[field])
        }

        for (let step = 0; step < 60; step += 1) {
          const index = Math.floor(random() * devices.length)
          const db = devices[index] as Db
          const id = pickOne(random, ids)
          const now = timeAt(step, skews[index])
          const seq = sent.length + 1
          if (random() < 0.12) {
            const payload = legacyPayload(random, id, now)
            sent.push({ payload, seq })
            const [row] = payload.tasks
            if (!row) throw new Error("ligne absente")
            // At the same instant, the later entry of the log wins over the earlier one.
            for (const field of FIELDS)
              if (row.clocks[field] !== NEVER)
                reference.record(id, field, legacyClock(row.updatedAt, seq), (row as MergeableRow)[field])
            continue
          }
          const edit = pickOne(random, EDITS)(random)
          await db
            .update(tasks)
            .set({ ...edit, updatedAt: iso(now), syncVersion: null })
            .where(eq(tasks.id, id))
          const [row] = await db.select().from(tasks).where(eq(tasks.id, id))
          if (!row) throw new Error("ligne absente")
          for (const field of FIELDS) reference.record(id, field, clockOf(row, field), (row as MergeableRow)[field])
          sent.push({ payload: payloadOf(row as MergeableRow), seq })
          if (random() < 0.5) {
            const late = pickOne(random, sent)
            await applyPayload(pickOne(random, devices), late.payload, late.seq)
          }
        }

        for (const db of devices) {
          const deliveries = shuffled(random, [...sent, ...sent.filter(() => random() < 0.3)])
          for (const { payload, seq } of deliveries) await applyPayload(db, payload, seq)
        }
        const contents = await Promise.all(devices.map(async (db) => contentOf(await readRows(db))))
        for (const content of contents) expect(content).toEqual(contents[0] as (typeof contents)[number])
        for (const { id, values, clocks } of contents[0] ?? []) {
          FIELDS.forEach((field, index) => {
            const winner = reference.valueOf(id, field)
            expect([field, clocks[field], JSON.stringify(values[index] ?? null)]).toEqual([
              field,
              winner?.clock,
              winner?.value,
            ])
          })
        }
      }
    },
    TIMEOUT_MS,
  )
})

describe("convergence à travers un vrai relais", () => {
  let store: Store
  let api: ReturnType<typeof createApi>

  beforeEach(() => {
    store = openStore(":memory:", { maxUserBytes: 60_000 })
    api = createApi({ store })
  })
  afterEach(() => store.close())

  test(
    "des appareils synchronisés au hasard, avec coupures et compactages, finissent identiques",
    async () => {
      for (let seed = 100; seed < 102; seed += 1) {
        const random = seeded(seed)
        const vault = await deriveVault(generateMasterKey())
        const devices = await Promise.all(Array.from({ length: 4 }, () => createMemoryDb()))
        const skews = devices.map(() => Math.floor(random() * 8) * CLOCK_TICK)
        let cuts = 0
        const flaky: FetchLike = async (url, init) => {
          if (random() < 0.12) throw new Error("coupure avant")
          const response = await api.request(url, init)
          // The relay took the request, but its answer is lost: the entry will be sent twice.
          if (random() < 0.12) {
            cuts += 1
            throw new Error("coupure après")
          }
          return response
        }
        const sync = (db: Db, fetch: FetchLike) =>
          synchronize({ serverUrl: "https://tickleaf.test", vault, fetch, access: directAccess(db), pullPageSize: 3 })

        let created = 0
        for (let step = 0; step < 120; step += 1) {
          const index = Math.floor(random() * devices.length)
          const db = devices[index] as Db
          const now = iso(timeAt(step, skews[index]))
          const rows = await readRows(db)
          if (rows.length === 0 || random() < 0.08) {
            created += 1
            await db.insert(tasks).values({ id: `t${created}`, title: "Neuf", createdAt: now, updatedAt: now })
          } else {
            const { id } = pickOne(random, rows)
            const edit = pickOne(random, [...EDITS, ...TIME_EDITS])(random)
            await db
              .update(tasks)
              .set({ ...edit, updatedAt: now, syncVersion: null })
              .where(eq(tasks.id, id))
          }
          if (random() < 0.4) await sync(pickOne(random, devices), flaky).catch(() => undefined)
        }

        for (let round = 0; round < 3; round += 1) {
          for (const db of shuffled(random, devices))
            await sync(db, (url, init) => Promise.resolve(api.request(url, init)))
        }
        expect(cuts).toBeGreaterThan(0)
        const fresh = await createMemoryDb()
        await sync(fresh, async (url, init) => api.request(url, init))
        const expected = contentOf(await readRows(fresh))
        expect(expected).toHaveLength(created)
        for (const db of devices) {
          expect(contentOf(await readRows(db))).toEqual(expected)
          expect(await countPendingRows(db)).toBe(0)
        }
        expect(
          expected.every(({ values }) => {
            const read = (field: string) => values[FIELDS.indexOf(field)]
            return read("dueTime") !== null || read("dueTimeZone") === null
          }),
        ).toBe(true)
      }
    },
    TIMEOUT_MS,
  )
})
