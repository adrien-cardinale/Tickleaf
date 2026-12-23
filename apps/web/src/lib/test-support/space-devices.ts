import {
  attachments,
  type Db,
  favoritePlaces,
  members,
  projects,
  sections,
  spaces,
  syncState,
  taskOverlays,
  tasks,
} from "@tickleaf/db"
import { and, eq, isNull } from "@tickleaf/db/orm"
import { deriveVault, type Vault } from "../crypto/envelope"
import { generateMasterKey } from "../crypto/master-key"
import { observeUpdate } from "../services/clock"
import { LogGoneError, openRemoteLog, type SharingRemote } from "../sharing/remote-log"
import {
  isCut,
  isGone,
  readRotation,
  recordCut,
  recordGone,
  recordRotation,
  rotationOf,
} from "../sharing/rotation-notice"
import { maintainSpaces, settleSpaces } from "../sharing/settle"
import { listSpaces, spaceVault } from "../sharing/spaces"
import { payloadSchema, type SyncPayload } from "../sync/sync-schemas"
import type { DbAccess, FetchLike } from "../sync/sync-transport"
import { createMemoryDb, directAccess } from "./memory-db"

// A minimal client for the logs of spaces, the newest version of a row winning as a whole. It stands in for lib/sync
// so that the sharing tests only depend on the contract between the two.

export const SERVER_URL = "https://tickleaf.test"

export type Device = { db: Db; access: DbAccess; masterKey: Uint8Array; remote: SharingRemote; hasRelay: boolean }

export async function openDevice(fetch: FetchLike, masterKey = generateMasterKey(), hasRelay = true): Promise<Device> {
  const db = await createMemoryDb()
  const access = directAccess(db)
  const device: Device = { db, access, masterKey, remote: { fetch, masterKey }, hasRelay }
  device.remote.syncSpace = (spaceId) => syncSpace(device, spaceId)
  return device
}

const PERSONAL_TABLES = { projects, sections, tasks, favoritePlaces, attachments, spaces, taskOverlays } as const
const SPACE_TABLES = { projects, sections, tasks, attachments, members } as const

type Table = (typeof PERSONAL_TABLES)[keyof typeof PERSONAL_TABLES] | (typeof SPACE_TABLES)[keyof typeof SPACE_TABLES]
type Row = { id: string; updatedAt: string; syncVersion: number | null; spaceId?: string | null } & Record<
  string,
  unknown
>
type Log = { db: Db; remote: SharingRemote; serverUrl: string; vault: Vault; spaceId: string | null }

function tablesOf(spaceId: string | null): [string, Table][] {
  return Object.entries(spaceId === null ? PERSONAL_TABLES : SPACE_TABLES)
}

async function readCursor(db: Db, key: string): Promise<number> {
  const [row] = await db.select().from(syncState).where(eq(syncState.key, key))
  return Number(row?.value ?? 0)
}

async function writeCursor(db: Db, key: string, cursor: number): Promise<void> {
  const value = String(cursor)
  await db.insert(syncState).values({ key, value }).onConflictDoUpdate({ target: syncState.key, set: { value } })
}

async function withPersonalFields(db: Db, row: Row): Promise<Row> {
  const [overlay] = await db.select().from(taskOverlays).where(eq(taskOverlays.id, row.id))
  const { reminderAt = null, focusDate = null, place = null } = overlay ?? {}
  return { ...row, reminderAt, focusDate, place }
}

async function applyRow(db: Db, table: Table, spaceId: string | null, incoming: Row, seq: number): Promise<void> {
  observeUpdate(incoming.updatedAt)
  const [local]: Row[] = await db.select().from(table).where(eq(table.id, incoming.id))
  const isPersonalOnly = !("spaceId" in table)
  if (local && !isPersonalOnly && (local.spaceId ?? null) !== spaceId) return
  if (local && local.updatedAt > incoming.updatedAt) return
  const row = table === tasks && spaceId !== null ? await withPersonalFields(db, incoming) : incoming
  const values = { ...row, ...(isPersonalOnly ? {} : { spaceId }), syncVersion: seq } as never
  await db.insert(table).values(values).onConflictDoUpdate({ target: table.id, set: values })
}

async function reapplyOverlays(db: Db, payload: SyncPayload): Promise<void> {
  for (const { id, reminderAt, focusDate, place, deletedAt } of payload.taskOverlays) {
    if (deletedAt === null) await db.update(tasks).set({ reminderAt, focusDate, place }).where(eq(tasks.id, id))
  }
}

async function pull({ db, remote, serverUrl, vault, spaceId }: Log): Promise<void> {
  const cursorKey = `cursor:${spaceId ?? "personal"}`
  const cursor = await readCursor(db, cursorKey)
  const entries = await openRemoteLog(remote, serverUrl, vault).read(cursor)
  if (spaceId !== null && entries[0] && entries[0].seq !== cursor + 1) await recordCut(db, spaceId)
  for (const { seq, plain } of entries) {
    const rotation = spaceId === null ? null : readRotation(plain)
    if (rotation && spaceId !== null) return recordRotation(db, spaceId, rotation)
    const parsed = payloadSchema.safeParse(plain)
    if (parsed.success) {
      for (const [name, table] of tablesOf(spaceId)) {
        for (const row of parsed.data[name as keyof SyncPayload] as unknown as Row[]) {
          await applyRow(db, table, spaceId, row, seq)
        }
      }
      if (spaceId === null) await reapplyOverlays(db, parsed.data)
    }
    await writeCursor(db, cursorKey, seq)
  }
}

function outgoing(table: Table, spaceId: string | null, { syncVersion: _, spaceId: __, ...row }: Row) {
  if (table !== tasks || spaceId === null) return row
  const { reminderAt: ___, focusDate: ____, place: _____, ...shared } = row
  return shared
}

async function push({ db, remote, serverUrl, vault, spaceId }: Log): Promise<void> {
  const payload: Record<string, unknown[]> = {}
  const sent: { table: Table; row: Row }[] = []
  for (const [name, table] of tablesOf(spaceId)) {
    const inLog =
      "spaceId" in table ? (spaceId === null ? isNull(table.spaceId) : eq(table.spaceId, spaceId)) : undefined
    const rows: Row[] = await db
      .select()
      .from(table)
      .where(and(isNull(table.syncVersion), inLog))
    if (rows.length > 0) payload[name] = rows.map((row) => outgoing(table, spaceId, row))
    sent.push(...rows.map((row) => ({ table, row })))
  }
  if (sent.length === 0) return
  const seq = await openRemoteLog(remote, serverUrl, vault).append(payload)
  for (const { table, row } of sent) {
    const unchanged = and(eq(table.id, row.id), eq(table.updatedAt, row.updatedAt))
    const inLog = "spaceId" in table && spaceId !== null ? eq(table.spaceId, spaceId) : undefined
    await db.update(table).set({ syncVersion: seq }).where(and(unchanged, inLog))
  }
}

export async function syncSpace(device: Device, spaceId: string, beforePush?: () => Promise<unknown>): Promise<void> {
  const { db, remote } = device
  const space = (await listSpaces(db)).find((candidate) => candidate.id === spaceId)
  if (!space || (await rotationOf(db, spaceId)) || (await isGone(db, spaceId))) return
  const log = { db, remote, serverUrl: space.serverUrl, vault: await spaceVault(space), spaceId }
  try {
    await pull(log)
    await beforePush?.()
    if (!(await rotationOf(db, spaceId)) && !(await isCut(db, spaceId))) await push(log)
  } catch (error) {
    if (!(error instanceof LogGoneError)) throw error
    await recordGone(db, spaceId)
  }
}

async function syncPersonal({ db, remote, masterKey, hasRelay }: Device): Promise<void> {
  if (!hasRelay) return
  const log = { db, remote, serverUrl: SERVER_URL, vault: await deriveVault(masterKey), spaceId: null }
  await pull(log)
  await push(log)
}

export async function syncDevice(device: Device): Promise<void> {
  await syncPersonal(device)
  await settleSpaces(device.db, device.masterKey)
  for (const { id } of await listSpaces(device.db)) await syncSpace(device, id)
  for (const id of await settleSpaces(device.db, device.masterKey)) await syncSpace(device, id)
  for (const id of await maintainSpaces(device.access, device.remote)) await syncSpace(device, id)
  await syncPersonal(device)
}

/** Everything the holder of a space key can read on the relay, whether or not the app would show it. */
export async function readableIn(device: Device, space: { key: string; serverUrl: string }): Promise<string> {
  const log = openRemoteLog(device.remote, space.serverUrl, await spaceVault(space))
  return JSON.stringify(await log.read())
}
