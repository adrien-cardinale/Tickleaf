import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import type { Attachment } from "@tickleaf/core"
import { attachments, type Db, projects, spaces, tasks } from "@tickleaf/db"
import { eq } from "@tickleaf/db/orm"
import { createApi } from "../../../../server/src/app"
import { openStore, type Store, type StoreOptions } from "../../../../server/src/store"
import { deriveVault, type Vault } from "../crypto/envelope"
import { generateMasterKey } from "../crypto/master-key"
import { seedUpdateClock } from "../services/clock"
import { createProject } from "../services/projects"
import { createTask, deleteTask, restoreTasks, updateTask } from "../services/tasks"
import { purgeSpace } from "../sharing/space-rows"
import { type FetchLike, synchronize } from "../sync/sync-client"
import { PAYLOAD_VERSION } from "../sync/sync-schemas"
import { appendToLog } from "../sync/sync-transport"
import { createMemoryDb, directAccess } from "../test-support/memory-db"
import { addAttachment, copyAttachments, readAttachment, removeAttachment, restoreAttachment } from "./attachments"
import { loadAttachment } from "./file-download"
import type { FileContext } from "./file-logs"
import { createMemoryFileStore, type FileStore } from "./file-store"
import { type FileSyncOptions, syncFiles } from "./file-sync"

const SERVER_URL = "https://tickleaf.test"
const EMPTY_ENTRY = JSON.stringify({ v: PAYLOAD_VERSION })
const MEGABYTE = 1024 * 1024
const DAY_MS = 24 * 60 * 60 * 1000

type Device = FileContext & { db: Db; files: FileStore; vaults: Map<string | null, Vault>; fetch: FetchLike }

let store: Store
let account: Vault
let relay: FetchLike
let phone: Device
let laptop: Device

function openRelay(options: StoreOptions = {}): void {
  store?.close()
  store = openStore(":memory:", options)
  const api = createApi({ store })
  relay = async (url, init) => api.request(url, init)
}

async function newDevice(...vaults: [string | null, Vault][]): Promise<Device> {
  const db = await createMemoryDb()
  const device: Device = {
    db,
    files: createMemoryFileStore(),
    vaults: new Map(vaults),
    access: directAccess(db),
    fetch: (url, init) => relay(url, init),
    remoteOf: async (spaceId) => {
      const vault = device.vaults.get(spaceId)
      return vault
        ? { serverUrl: SERVER_URL, vault, fetch: (url, init) => device.fetch(url, init), retryDelaysMs: [0, 0] }
        : null
    },
  }
  return device
}

async function newVault(): Promise<Vault> {
  return deriveVault(generateMasterKey())
}

/** The relay only takes files for a log it knows. */
async function openLogOf(vault: Vault): Promise<void> {
  await appendToLog({ serverUrl: SERVER_URL, vault, fetch: relay, access: phone.access }, EMPTY_ENTRY, false)
}

function sync(device: Device, options: Partial<FileSyncOptions> = {}) {
  return syncFiles({ ...device, ...options })
}

function randomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length)
  for (let start = 0; start < length; start += 65_536) crypto.getRandomValues(bytes.subarray(start, start + 65_536))
  return bytes
}

async function addTask(device: Device, spaceId: string | null = null): Promise<string> {
  const { id } = await createTask(device.db, { title: "Tâche", due: null, projectId: null })
  await device.db.update(tasks).set({ spaceId }).where(eq(tasks.id, id))
  return id
}

async function addFile(device: Device, bytes: Uint8Array, taskId?: string): Promise<Attachment> {
  const target = taskId ?? (await addTask(device))
  return addAttachment(device.access, device.files, target, { name: "secret-facture.pdf", contentType: "x/y", bytes })
}

async function syncRows({ access, vaults }: Device): Promise<void> {
  for (const [spaceId, vault] of vaults) {
    await synchronize({ serverUrl: SERVER_URL, vault, fetch: relay, access, spaceId: spaceId ?? undefined })
  }
}

/** The rows travel through the logs, like in the app. */
async function shareRows(from: Device, to: Device): Promise<void> {
  await syncRows(from)
  await syncRows(to)
}

/** For someone who got hold of the rows without the key of the log. */
async function leakRows(from: Device, to: Device): Promise<void> {
  await to.db.insert(tasks).values(await from.db.select().from(tasks))
  await to.db.insert(attachments).values(await from.db.select().from(attachments))
}

function remoteFiles(vault = account) {
  return store.files.list(vault.credentials.userId, "", 1000).files
}

function inDays(days: number): Date {
  return new Date(Date.now() + days * DAY_MS)
}

function isChunk(init: RequestInit, method: "PUT" | "GET", url: string): boolean {
  return init.method === method && url.includes("/chunks/")
}

beforeEach(async () => {
  seedUpdateClock(null)
  openRelay()
  account = await newVault()
  phone = await newDevice([null, account])
  laptop = await newDevice([null, account])
  await openLogOf(account)
})

afterEach(() => {
  store.close()
  store = undefined as unknown as Store
})

describe("échange entre deux appareils", () => {
  test("envoie un fichier de 25 Mo et le rend identique sur l'autre appareil", async () => {
    const bytes = randomBytes(25 * MEGABYTE)
    const attachment = await addFile(phone, bytes)
    expect(await sync(phone)).toMatchObject({ uploaded: 1, waiting: [], logs: [{ spaceId: null, state: "ok" }] })
    expect(await sync(phone)).toMatchObject({ uploaded: 0 })

    await shareRows(phone, laptop)
    expect(await readAttachment(laptop.files, attachment)).toBeNull()
    expect(Buffer.from(await loadAttachment(laptop, attachment)).equals(Buffer.from(bytes))).toBe(true)
    laptop.fetch = async () => Promise.reject(new Error("hors ligne"))
    expect(await loadAttachment(laptop, attachment)).toHaveLength(bytes.length)
  })

  test("accepte un fichier vide et une taille juste au bord d'un morceau", async () => {
    for (const size of [0, 1, 4096, 2 * MEGABYTE, 2 * MEGABYTE + 1]) {
      const bytes = randomBytes(size)
      const attachment = await addFile(phone, bytes)
      await sync(phone)
      await shareRows(phone, laptop)
      expect(await loadAttachment(laptop, attachment)).toEqual(bytes)
    }
  })

  test("ne télécharge d'avance que les petits fichiers", async () => {
    const small = await addFile(phone, randomBytes(1000))
    const large = await addFile(phone, randomBytes(50_000))
    await sync(phone)
    await shareRows(phone, laptop)
    expect(await sync(laptop)).toMatchObject({ downloaded: 0 })
    expect(await sync(laptop, { prefetchBytes: 10_000 })).toMatchObject({ downloaded: 1 })
    expect(await readAttachment(laptop.files, small)).not.toBeNull()
    expect(await readAttachment(laptop.files, large)).toBeNull()
  })

  test("ne montre au relais ni nom, ni type, ni empreinte, ni taille exacte", async () => {
    const seen: string[] = []
    phone.fetch = async (url, init) => {
      const body = init.body instanceof Uint8Array ? Buffer.from(init.body).toString("latin1") : String(init.body ?? "")
      seen.push(url, JSON.stringify(init.headers), body)
      return relay(url, init)
    }
    const bytes = new TextEncoder().encode("contenu lisible ".repeat(10))
    const attachment = await addFile(phone, bytes)
    await sync(phone)
    const traffic = seen.join("\n")
    for (const secret of ["facture", "x/y", "contenu lisible", attachment.sha256]) expect(traffic).not.toContain(secret)

    const other = await addFile(phone, new TextEncoder().encode("autre taille"))
    await sync(phone)
    const sizeOf = (id: string) => store.files.readChunk(account.credentials.userId, id, 0)?.length
    expect(sizeOf(other.id)).toBe(sizeOf(attachment.id) ?? 0)
  })
})

describe("interruption", () => {
  test("reprend l'envoi au morceau manquant", async () => {
    await addFile(phone, randomBytes(9 * MEGABYTE))
    let sent = 0
    phone.fetch = async (url, init) => {
      if (isChunk(init, "PUT", url) && sent >= 2) throw new Error("coupure")
      if (isChunk(init, "PUT", url)) sent += 1
      return relay(url, init)
    }
    const interrupted = await sync(phone)
    expect(interrupted).toMatchObject({ uploaded: 0, logs: [{ state: "network" }] })
    expect(interrupted.waiting).toHaveLength(1)
    expect(remoteFiles()[0]?.missing).toEqual([2, 3, 4])

    const resumed: string[] = []
    phone.fetch = async (url, init) => {
      if (isChunk(init, "PUT", url)) resumed.push(url)
      return relay(url, init)
    }
    expect(await sync(phone)).toMatchObject({ uploaded: 1, waiting: [] })
    expect(resumed).toHaveLength(3)
  })

  test("réessaie un morceau perdu en route, à l'envoi comme à la réception", async () => {
    const bytes = randomBytes(3 * MEGABYTE)
    const attachment = await addFile(phone, bytes)
    const flaky = (): FetchLike => {
      const seen = new Set<string>()
      return async (url, init) => {
        if (url.includes("/chunks/") && !seen.has(url)) {
          seen.add(url)
          return new Response("panne", { status: 502 })
        }
        return relay(url, init)
      }
    }
    phone.fetch = flaky()
    laptop.fetch = flaky()
    expect(await sync(phone)).toMatchObject({ uploaded: 1 })
    await shareRows(phone, laptop)
    expect(await loadAttachment(laptop, attachment)).toEqual(bytes)
  })

  test("s'arrête quand on le demande, sans rien perdre", async () => {
    await addFile(phone, randomBytes(5 * MEGABYTE))
    const controller = new AbortController()
    phone.fetch = async (url, init) => {
      if (isChunk(init, "PUT", url)) controller.abort()
      return relay(url, init)
    }
    await expect(sync(phone, { signal: controller.signal })).rejects.toMatchObject({ kind: "interrupted" })
    expect(await sync(phone)).toMatchObject({ uploaded: 1, waiting: [] })
  })

  test("se limite en nombre de requêtes et finit aux passages suivants", async () => {
    for (let index = 0; index < 5; index += 1) await addFile(phone, randomBytes(100 + index))
    expect(await sync(phone, { maxTransfers: 2 })).toMatchObject({ uploaded: 2, hasMore: true })
    expect(await sync(phone, { maxTransfers: 2 })).toMatchObject({ uploaded: 2, hasMore: true })
    expect(await sync(phone, { maxTransfers: 2 })).toMatchObject({ uploaded: 1, hasMore: false, waiting: [] })
  })

  test("s'arrête au premier refus pour excès de requêtes", async () => {
    for (let index = 0; index < 4; index += 1) await addFile(phone, randomBytes(100 + index))
    let puts = 0
    phone.fetch = async (url, init) => {
      if (!isChunk(init, "PUT", url)) return relay(url, init)
      puts += 1
      return new Response("{}", { status: 429 })
    }
    expect(await sync(phone)).toMatchObject({ uploaded: 0, logs: [{ state: "busy" }] })
    expect(puts).toBe(1)
  })
})

describe("relais qui ne peut pas recevoir", () => {
  test("un ancien relais donne un état clair, en une seule requête", async () => {
    const attachment = await addFile(phone, randomBytes(10))
    let requests = 0
    const oldRelay: FetchLike = async () => {
      requests += 1
      return new Response(JSON.stringify({ error: "Ressource introuvable" }), { status: 404 })
    }
    phone.fetch = oldRelay
    laptop.fetch = oldRelay
    const report = await sync(phone, { prefetchBytes: MEGABYTE })
    expect(report).toMatchObject({ waiting: [attachment.id], logs: [{ state: "unsupported" }] })
    expect(report.logs[0]?.message).toBeTruthy()
    expect(requests).toBe(1)
    await shareRows(phone, laptop)
    await expect(loadAttachment(laptop, attachment)).rejects.toMatchObject({ kind: "unsupported" })
  })

  test("sans relais, garde les fichiers sur l'appareil", async () => {
    phone.vaults.clear()
    const attachment = await addFile(phone, randomBytes(10))
    expect(await sync(phone)).toMatchObject({ waiting: [attachment.id], logs: [{ state: "local" }] })
  })

  test("attend que le relais connaisse le journal", async () => {
    openRelay()
    const attachment = await addFile(phone, randomBytes(10))
    expect(await sync(phone)).toMatchObject({ waiting: [attachment.id], logs: [{ state: "waiting" }] })
    await openLogOf(account)
    expect(await sync(phone)).toMatchObject({ uploaded: 1, logs: [{ state: "ok" }] })
  })

  test("quota atteint : envoie ce qui tient, ne tente pas le reste", async () => {
    openRelay({ maxUserBytes: 60_000 })
    await openLogOf(account)
    const large = await addFile(phone, randomBytes(100_000))
    await addFile(phone, randomBytes(20_000))
    let refused = 0
    phone.fetch = async (url, init) => {
      const response = await relay(url, init)
      if (response.status === 413) refused += 1
      return response
    }
    expect(await sync(phone)).toMatchObject({ uploaded: 1, waiting: [large.id], logs: [{ state: "quota" }] })
    expect(refused).toBe(0)
  })

  test("relais plein : un seul refus par passage", async () => {
    openRelay({ maxTotalBytes: 300_000 })
    await openLogOf(account)
    for (let index = 0; index < 4; index += 1) await addFile(phone, randomBytes(200_000 + index))
    let refused = 0
    phone.fetch = async (url, init) => {
      const response = await relay(url, init)
      if (response.status === 413) refused += 1
      return response
    }
    expect(await sync(phone)).toMatchObject({ uploaded: 1, logs: [{ state: "quota" }] })
    expect(refused).toBe(1)
  })

  test("quota atteint : la place d'un fichier supprimé depuis une heure sert aux nouveaux", async () => {
    openRelay({ maxUserBytes: 150_000 })
    await openLogOf(account)
    const old = await addFile(phone, randomBytes(100_000))
    await sync(phone)
    await removeAttachment(phone.db, old.id)
    const fresh = await addFile(phone, randomBytes(110_000))
    expect(await sync(phone)).toMatchObject({ uploaded: 0, removed: 0, logs: [{ state: "quota" }] })
    expect(await sync(phone, { now: inDays(0.1) })).toMatchObject({ uploaded: 1, removed: 1, logs: [{ state: "ok" }] })
    expect(remoteFiles().map(({ id }) => id)).toEqual([fresh.id])
  })

  test("appareil plein : ouvre le fichier sans le garder", async () => {
    const bytes = randomBytes(100)
    const attachment = await addFile(phone, bytes)
    await sync(phone)
    await shareRows(phone, laptop)
    const { FileError } = await import("./file-error")
    laptop.files.put = async () => Promise.reject(new FileError("storage-full"))
    expect(await loadAttachment(laptop, attachment)).toEqual(bytes)
    expect(await sync(laptop, { prefetchBytes: MEGABYTE })).toMatchObject({ logs: [{ state: "ok" }] })
  })
})

describe("relais malveillant ou mauvaise clé", () => {
  async function sentFile(size = 5 * MEGABYTE): Promise<Attachment> {
    const attachment = await addFile(phone, randomBytes(size))
    await sync(phone)
    await shareRows(phone, laptop)
    return attachment
  }

  test("refuse un morceau modifié et ne le garde pas", async () => {
    const attachment = await sentFile()
    laptop.fetch = async (url, init) => {
      const response = await relay(url, init)
      if (!url.includes("/chunks/1")) return response
      const bytes = new Uint8Array(await response.arrayBuffer())
      bytes[5000] = (bytes[5000] ?? 0) ^ 1
      return new Response(bytes)
    }
    await expect(loadAttachment(laptop, attachment)).rejects.toMatchObject({ kind: "corrupt" })
    expect(await laptop.files.has(attachment.sha256)).toBe(false)
    const report = await sync(laptop, { prefetchBytes: 10 * MEGABYTE })
    expect(report).toMatchObject({ corrupt: [attachment.id], downloaded: 0, logs: [{ state: "ok" }] })
    const skip = new Set(report.corrupt)
    expect(await sync(laptop, { prefetchBytes: 10 * MEGABYTE, skip })).toMatchObject({ corrupt: [] })
  })

  test("refuse deux morceaux échangés, tronqués ou venus d'un autre fichier", async () => {
    const attachment = await sentFile()
    const other = await sentFile()
    const swaps: ((url: string) => string)[] = [
      (url) => url.replace(/chunks\/[01]$/, (end) => (end.endsWith("0") ? "chunks/1" : "chunks/0")),
      (url) => url.replace(attachment.id, other.id),
    ]
    for (const swap of swaps) {
      laptop.fetch = async (url, init) => relay(swap(url), init)
      await expect(loadAttachment(laptop, attachment)).rejects.toMatchObject({ kind: "corrupt" })
    }
    laptop.fetch = async (url, init) => {
      const response = await relay(url, init)
      return url.includes("/chunks/") ? new Response((await response.arrayBuffer()).slice(0, 1000)) : response
    }
    await expect(loadAttachment(laptop, attachment)).rejects.toMatchObject({ kind: "corrupt" })
  })

  test("un fichier ne peut pas passer pour une entrée du journal", async () => {
    const payload = JSON.stringify({ v: 1, tasks: [] }).padEnd(4096)
    const attachment = await addFile(phone, new TextEncoder().encode(payload))
    await sync(phone)
    const chunk = store.files.readChunk(account.credentials.userId, attachment.id, 0)
    if (!chunk) throw new Error("morceau absent")
    const plain = new TextDecoder().decode(await account.decrypt(new Uint8Array(chunk)))
    expect(plain).toContain(payload)
    expect(() => JSON.parse(plain)).toThrow()
  })

  test("un autre compte ne lit rien, même avec les lignes", async () => {
    const attachment = await sentFile(1000)
    const stranger = await newVault()
    await openLogOf(stranger)
    const intruder = await newDevice([null, stranger])
    await leakRows(phone, intruder)
    await expect(loadAttachment(intruder, attachment)).rejects.toMatchObject({ kind: "missing" })

    const forged = { ...stranger, credentials: { ...stranger.credentials, userId: account.credentials.userId } }
    intruder.vaults.set(null, forged)
    await expect(loadAttachment(intruder, attachment)).rejects.toMatchObject({ kind: "unauthorized" })
    expect(await sync(intruder)).toMatchObject({ logs: [{ state: "unauthorized" }] })

    intruder.vaults.set(null, { ...stranger, credentials: account.credentials })
    await expect(loadAttachment(intruder, attachment)).rejects.toMatchObject({ kind: "corrupt" })
  })
})

describe("suppression", () => {
  test("retire du relais le fichier d'une tâche supprimée, après une semaine", async () => {
    const attachment = await addFile(phone, randomBytes(100))
    await sync(phone)
    await deleteTask(phone.db, attachment.taskId)
    expect(await sync(phone, { now: inDays(6) })).toMatchObject({ removed: 0 })
    expect(remoteFiles()).toHaveLength(1)
    expect(await sync(phone, { now: inDays(8) })).toMatchObject({ removed: 1 })
    expect(remoteFiles()).toHaveLength(0)
    expect(await phone.files.has(attachment.sha256)).toBe(false)
  })

  test("annuler une suppression rend le fichier, même renvoyé au relais", async () => {
    const attachment = await addFile(phone, randomBytes(100))
    await sync(phone)
    const removed = await deleteTask(phone.db, attachment.taskId)
    await removeAttachment(phone.db, attachment.id)
    await sync(phone)
    await restoreTasks(phone.db, removed)
    await restoreAttachment(phone.db, attachment.id)
    expect(await readAttachment(phone.files, attachment)).not.toBeNull()
    expect(await sync(phone, { now: inDays(30) })).toMatchObject({ removed: 0, waiting: [] })
    expect(remoteFiles()).toHaveLength(1)
  })
})

describe("listes partagées", () => {
  const SPACE = "a".repeat(32)
  const NEXT_SPACE = "b".repeat(32)

  function spaceRow(id: string, deletedAt: string | null = null) {
    const now = new Date().toISOString()
    return {
      id,
      name: "Famille",
      key: "clé",
      serverUrl: SERVER_URL,
      memberId: "m",
      createdAt: now,
      updatedAt: now,
      deletedAt,
    }
  }

  async function shareSpace(id: string, ...devices: Device[]): Promise<Vault> {
    const vault = await newVault()
    await openLogOf(vault)
    for (const device of devices) {
      device.vaults.set(id, vault)
      await device.db.insert(spaces).values(spaceRow(id)).onConflictDoNothing()
    }
    return vault
  }

  /** What removing a member does: same rows, new space, old space kept as deleted. */
  async function rotateKey(device: Device): Promise<void> {
    await device.db.update(tasks).set({ spaceId: NEXT_SPACE }).where(eq(tasks.spaceId, SPACE))
    await device.db.update(attachments).set({ spaceId: NEXT_SPACE }).where(eq(attachments.spaceId, SPACE))
    await device.db.update(spaces).set({ deletedAt: new Date().toISOString() }).where(eq(spaces.id, SPACE))
  }

  /** Moves a task the way sharing does: new ids in the target, old rows deleted. */
  async function moveTask(device: Device, taskId: string, spaceId: string | null): Promise<Attachment> {
    const target = await addTask(device, spaceId)
    const [copy] = await copyAttachments(device.db, taskId, target)
    if (!copy) throw new Error("copie absente")
    await deleteTask(device.db, taskId)
    const [original] = await device.db.select().from(attachments).where(eq(attachments.taskId, taskId))
    if (original) await removeAttachment(device.db, original.id)
    return copy
  }

  let relative: Device

  beforeEach(async () => {
    relative = await newDevice([null, await newVault()])
  })

  test("un proche lit le fichier d'une liste partagée, pas ceux du journal personnel", async () => {
    const space = await shareSpace(SPACE, phone, relative)
    const personal = await addFile(phone, randomBytes(50))
    const shared = await addFile(phone, randomBytes(60), await addTask(phone, SPACE))
    expect(await sync(phone)).toMatchObject({ uploaded: 2 })
    expect(remoteFiles(space).map(({ id }) => id)).toEqual([shared.id])
    await shareRows(phone, relative)
    expect(await loadAttachment(relative, shared)).toHaveLength(60)
    await expect(loadAttachment(relative, personal)).rejects.toMatchObject({ kind: "missing" })
  })

  test("déplacer une tâche vers une liste partagée renvoie son fichier sous la clé de l'espace", async () => {
    const space = await shareSpace(SPACE, phone, relative)
    const bytes = randomBytes(3 * MEGABYTE)
    const original = await addFile(phone, bytes)
    await sync(phone)
    const moved = await moveTask(phone, original.taskId, SPACE)
    expect(await readAttachment(phone.files, moved)).toEqual(bytes)
    expect(await sync(phone)).toMatchObject({ uploaded: 1, waiting: [], missing: [] })
    expect(remoteFiles(space)).toEqual([{ id: moved.id, chunks: 2, missing: [] }])
    await shareRows(phone, relative)
    expect(await loadAttachment(relative, moved)).toEqual(bytes)
  })

  test("un appareil sans le contenu le reprend de l'ancienne ligne supprimée", async () => {
    const space = await shareSpace(SPACE, phone, laptop)
    const bytes = randomBytes(1000)
    const original = await addFile(phone, bytes)
    await sync(phone)
    await shareRows(phone, laptop)
    const moved = await moveTask(laptop, original.taskId, SPACE)
    expect(await loadAttachment(laptop, moved)).toEqual(bytes)
    await laptop.files.delete(moved.sha256)
    expect(await sync(laptop)).toMatchObject({ uploaded: 1, missing: [] })
    expect(remoteFiles(space).map(({ id }) => id)).toEqual([moved.id])
  })

  test("garde l'ancien fichier tant que mes autres appareils voient encore l'ancienne tâche", async () => {
    await shareSpace(SPACE, phone)
    const list = await createProject(phone.db, "Maison")
    await phone.db.update(projects).set({ spaceId: SPACE }).where(eq(projects.id, list.id))
    const { id, taskId } = await addFile(phone, randomBytes(100))
    await sync(phone)
    await updateTask(phone.db, taskId, { projectId: list.id })
    expect(await sync(phone, { now: inDays(8) })).toMatchObject({ uploaded: 1, removed: 0 })
    expect(await sync(phone, { now: inDays(8) })).toMatchObject({ removed: 0 })
    expect(remoteFiles().map((file) => file.id)).toEqual([id])
    await syncRows(phone)
    expect(await sync(phone, { now: inDays(8) })).toMatchObject({ removed: 1 })
    expect(remoteFiles()).toEqual([])
  })

  test("n'efface pas l'ancien fichier tant que le nouveau n'est pas arrivé", async () => {
    await shareSpace(SPACE, phone)
    const original = await addFile(phone, randomBytes(1000))
    await sync(phone)
    const moved = await moveTask(phone, original.taskId, SPACE)
    const space = phone.vaults.get(SPACE)
    phone.vaults.delete(SPACE)
    expect(await sync(phone, { now: inDays(30) })).toMatchObject({ removed: 0, waiting: [moved.id] })
    expect(remoteFiles()).toHaveLength(1)
    expect(await phone.files.has(moved.sha256)).toBe(true)

    if (space) phone.vaults.set(SPACE, space)
    await sync(phone, { now: inDays(30) })
    expect(await sync(phone, { now: inDays(30) })).toMatchObject({ waiting: [] })
    expect(remoteFiles()).toHaveLength(0)
    expect(await phone.files.has(moved.sha256)).toBe(true)
  })

  test("ramène dans une liste sans relais le contenu resté dans l'espace", async () => {
    const space = await shareSpace(SPACE, phone, relative)
    const shared = await addFile(phone, randomBytes(500), await addTask(phone, SPACE))
    await sync(phone)
    await shareRows(phone, relative)
    relative.vaults.delete(null)
    const moved = await moveTask(relative, shared.taskId, null)
    expect(await sync(relative)).toMatchObject({ missing: [], waiting: [moved.id] })
    expect(await readAttachment(relative.files, moved)).toHaveLength(500)
    expect(remoteFiles(space)).toHaveLength(1)
  })

  describe("changement de clé après le départ d'un membre", () => {
    let file: Attachment
    let nextSpace: Vault

    beforeEach(async () => {
      await shareSpace(SPACE, phone, relative)
      file = await addFile(phone, randomBytes(2000), await addTask(phone, SPACE))
      await sync(phone)
      await shareRows(phone, relative)
      nextSpace = await shareSpace(NEXT_SPACE, phone, relative)
    })

    test("renvoie sous le nouvel espace, avec le même identifiant", async () => {
      await rotateKey(phone)
      expect(await sync(phone)).toMatchObject({ uploaded: 1, missing: [], waiting: [] })
      expect(remoteFiles(nextSpace).map(({ id }) => id)).toEqual([file.id])
    })

    test("un appareil sans le contenu le reprend de l'ancien espace", async () => {
      await rotateKey(relative)
      const moved = { ...file, spaceId: NEXT_SPACE }
      expect(await loadAttachment(relative, moved)).toHaveLength(2000)
      await relative.files.delete(file.sha256)
      expect(await sync(relative)).toMatchObject({ uploaded: 1, missing: [] })
      expect(remoteFiles(nextSpace)).toHaveLength(1)
    })

    test("ancien espace effacé : le fichier reste en attente d'un membre qui l'a", async () => {
      const oldSpace = phone.vaults.get(SPACE)
      if (!oldSpace) throw new Error("espace absent")
      store.deleteUser(oldSpace.credentials.userId)
      await rotateKey(relative)
      const moved = { ...file, spaceId: NEXT_SPACE }
      expect(await sync(relative)).toMatchObject({ missing: [file.id], logs: [{ state: "ok" }] })
      await expect(loadAttachment(relative, moved)).rejects.toMatchObject({ kind: "missing" })

      await rotateKey(phone)
      await sync(phone)
      expect(await loadAttachment(relative, moved)).toHaveLength(2000)
    })

    test("vide l'ancien espace après une semaine, une fois les fichiers renvoyés", async () => {
      const oldSpace = phone.vaults.get(SPACE)
      if (!oldSpace) throw new Error("espace absent")
      await rotateKey(phone)
      await sync(phone, { now: inDays(1) })
      expect(remoteFiles(oldSpace)).toHaveLength(1)
      expect(await sync(phone, { now: inDays(8) })).toMatchObject({ removed: 1 })
      expect(remoteFiles(oldSpace)).toHaveLength(0)
      expect(remoteFiles(nextSpace)).toHaveLength(1)
    })
  })

  describe("fichier nommé par un proche qui n'en a que l'empreinte", () => {
    /** A row that the relative writes in the space for a file they never had. */
    async function nameFile(file: Attachment, spaceId: string): Promise<Attachment> {
      const named = { ...file, id: crypto.randomUUID(), taskId: await addTask(relative, spaceId), spaceId }
      await relative.db.insert(attachments).values(named)
      await shareRows(relative, phone)
      return named
    }

    test("ne reçoit pas un fichier de mes listes personnelles", async () => {
      const space = await shareSpace(SPACE, phone, relative)
      const secret = await addFile(phone, randomBytes(400))
      const named = await nameFile(secret, SPACE)
      expect(await sync(phone)).toMatchObject({ uploaded: 1, missing: [named.id] })
      expect(await loadAttachment(phone, named)).toHaveLength(400)
      await sync(phone)
      expect(remoteFiles(space)).toEqual([])
      expect(remoteFiles().map(({ id }) => id)).toEqual([secret.id])
    })

    test("ne reçoit pas celui d'un autre groupe, même quand la tâche qui le nomme change de groupe", async () => {
      const space = await shareSpace(SPACE, phone, relative)
      const other = await shareSpace(NEXT_SPACE, phone, relative)
      await phone.db.update(spaces).set({ memberId: "autre" }).where(eq(spaces.id, NEXT_SPACE))
      const secret = await addFile(phone, randomBytes(400))
      const named = await nameFile(secret, SPACE)
      await moveTask(phone, named.taskId, NEXT_SPACE)
      const kept = await moveTask(phone, (await nameFile(secret, SPACE)).taskId, null)
      await moveTask(phone, kept.taskId, NEXT_SPACE)
      await sync(phone)
      expect([...remoteFiles(space), ...remoteFiles(other)]).toEqual([])
    })

    test("reçoit celui que quelqu'un ajoute vraiment au groupe", async () => {
      const space = await shareSpace(SPACE, phone, relative)
      const bytes = randomBytes(400)
      const named = await nameFile(await addFile(phone, bytes), SPACE)
      await addFile(phone, bytes, await addTask(phone, SPACE))
      await sync(phone)
      expect(remoteFiles(space).map(({ id }) => id)).toContain(named.id)
    })
  })

  test("un fichier reçu d'un groupe suit la tâche dans un autre, même après avoir quitté le premier", async () => {
    await shareSpace(SPACE, phone, relative)
    const shared = await addFile(relative, randomBytes(300), await addTask(relative, SPACE))
    await shareRows(relative, phone)
    await sync(relative)
    const mine = await moveTask(phone, shared.taskId, null)
    await sync(phone)
    expect(await readAttachment(phone.files, mine)).toHaveLength(300)
    await purgeSpace(phone.db, SPACE)
    phone.vaults.delete(SPACE)
    const next = await shareSpace(NEXT_SPACE, phone)
    await phone.db.update(spaces).set({ memberId: "autre" }).where(eq(spaces.id, NEXT_SPACE))
    const moved = await moveTask(phone, mine.taskId, NEXT_SPACE)
    expect(await sync(phone)).toMatchObject({ missing: [] })
    expect(remoteFiles(next).map(({ id }) => id)).toEqual([moved.id])
  })

  test("mon autre appareil envoie le fichier d'une liste que j'ai partagée depuis celui-ci", async () => {
    const space = await shareSpace(SPACE, phone, laptop)
    const original = await addFile(laptop, randomBytes(300))
    await shareRows(laptop, phone)
    const moved = await moveTask(phone, original.taskId, SPACE)
    expect(await sync(phone)).toMatchObject({ uploaded: 0, missing: [moved.id] })
    await shareRows(phone, laptop)
    expect(await sync(laptop)).toMatchObject({ uploaded: 1, missing: [] })
    expect(remoteFiles(space).map(({ id }) => id)).toEqual([moved.id])
  })

  test("quitter un espace n'efface pas les fichiers des autres", async () => {
    const space = await shareSpace(SPACE, phone, relative)
    await addFile(phone, randomBytes(100), await addTask(phone, SPACE))
    await sync(phone)
    await relative.db.update(spaces).set({ deletedAt: new Date().toISOString() })
    await sync(relative, { now: inDays(8) })
    expect(remoteFiles(space)).toHaveLength(1)
  })

  test("une ligne qu'aucun relais ne peut garder n'arrête ni ne fige l'échange", async () => {
    const file = await addFile(phone, randomBytes(10))
    await phone.db.insert(attachments).values([
      { ...file, id: "fichier-geant", size: Number.MAX_SAFE_INTEGER },
      { ...file, id: "../account" },
    ])
    expect(await sync(phone)).toMatchObject({ uploaded: 1, missing: [], logs: [{ state: "ok" }] })
    expect(remoteFiles().map(({ id }) => id)).toEqual([file.id])
  })
})
