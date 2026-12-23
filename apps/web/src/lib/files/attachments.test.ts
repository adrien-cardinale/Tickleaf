import { beforeEach, describe, expect, test } from "bun:test"
import { attachments, type Db, tasks } from "@tickleaf/db"
import { eq } from "@tickleaf/db/orm"
import { deriveVault } from "../crypto/envelope"
import { generateMasterKey } from "../crypto/master-key"
import { createTask, deleteTask } from "../services/tasks"
import { createMemoryDb, directAccess } from "../test-support/memory-db"
import {
  addAttachment,
  copyAttachments,
  listAttachments,
  listTaskAttachments,
  readAttachment,
  removeAttachment,
  restoreAttachment,
} from "./attachments"
import { MAX_FILE_BYTES } from "./file-error"
import { createMemoryFileStore, createRawMemoryStore, type FileStore, withFileEncryption } from "./file-store"
import { syncFiles } from "./file-sync"

const BYTES = new TextEncoder().encode("contenu du fichier")

let db: Db
let files: FileStore
let taskId: string

beforeEach(async () => {
  db = await createMemoryDb()
  files = createMemoryFileStore()
  taskId = (await createTask(db, { title: "Tâche", due: null, projectId: null })).id
})

function add(name = "note.txt", contentType = "text/plain", bytes = BYTES, toTaskId = taskId) {
  return addAttachment(directAccess(db), files, toTaskId, { name, contentType, bytes })
}

describe("pièces jointes d'une tâche", () => {
  test("garde le fichier et décrit son contenu", async () => {
    const attachment = await add("  note.txt ", "Text/Plain")
    expect(attachment).toMatchObject({ taskId, name: "note.txt", contentType: "text/plain", size: BYTES.length })
    expect(attachment.sha256).toBe(new Bun.CryptoHasher("sha256").update(BYTES).digest("hex"))
    expect(await readAttachment(files, attachment)).toEqual(BYTES)
    const [row] = await db.select().from(attachments)
    expect(row).toMatchObject({ id: attachment.id, syncVersion: null, clocks: {}, deletedAt: null })
  })

  test("accepte un fichier vide, sans nom ni type", async () => {
    const attachment = await add(" ", "", new Uint8Array())
    expect(attachment).toMatchObject({ size: 0, contentType: "application/octet-stream" })
    expect(attachment.name).not.toBe("")
    expect(await readAttachment(files, attachment)).toEqual(new Uint8Array())
  })

  test("range les fichiers dans leur ordre d'ajout", async () => {
    await add("un")
    await add("deux")
    expect((await listTaskAttachments(db, taskId)).map(({ name }) => name)).toEqual(["un", "deux"])
  })

  test("suit l'espace de la tâche", async () => {
    await db
      .update(tasks)
      .set({ spaceId: "f".repeat(32) })
      .where(eq(tasks.id, taskId))
    expect((await add()).spaceId).toBe("f".repeat(32))
  })

  test("refuse un fichier trop gros ou une tâche supprimée", async () => {
    await expect(add("gros", "", new Uint8Array(MAX_FILE_BYTES + 1))).rejects.toMatchObject({ kind: "too-large" })
    await deleteTask(db, taskId)
    await expect(add()).rejects.toThrow()
    expect(await listAttachments(db)).toEqual([])
  })

  test("supprime puis rétablit, avec une horloge pour la suppression", async () => {
    const attachment = await add()
    expect(await removeAttachment(db, attachment.id)).toMatchObject({ id: attachment.id })
    expect(await removeAttachment(db, attachment.id)).toBeNull()
    expect(await listAttachments(db)).toEqual([])
    const [removed] = await db.select().from(attachments)
    expect(removed?.clocks.deletedAt).toBe(removed?.updatedAt ?? "")
    await restoreAttachment(db, attachment.id)
    expect(await listAttachments(db)).toHaveLength(1)
    const [restored] = await db.select().from(attachments)
    expect(Date.parse(restored?.clocks.deletedAt ?? "")).toBeGreaterThan(Date.parse(removed?.updatedAt ?? ""))
    expect(await readAttachment(files, attachment)).toEqual(BYTES)
  })

  test("copie les lignes vers une tâche d'un autre espace, sans recopier le contenu", async () => {
    const original = await add()
    const target = await createTask(db, { title: "Partagée", due: null, projectId: null })
    await db
      .update(tasks)
      .set({ spaceId: "e".repeat(32) })
      .where(eq(tasks.id, target.id))
    const [copy] = await copyAttachments(db, taskId, target.id)
    if (!copy) throw new Error("copie absente")
    expect(copy).toMatchObject({ taskId: target.id, spaceId: "e".repeat(32), sha256: original.sha256 })
    expect(copy.id).not.toBe(original.id)
    expect(await readAttachment(files, copy)).toEqual(BYTES)
  })
})

describe("chiffrement sur l'appareil", () => {
  test("ne laisse ni le contenu ni son empreinte en clair", async () => {
    const contents = new Map<string, Uint8Array>()
    files = withFileEncryption(createRawMemoryStore(contents), await deriveVault(generateMasterKey()))
    const attachment = await add()
    const [entry] = [...contents]
    if (!entry) throw new Error("rien d'écrit")
    expect(entry[0]).not.toContain(attachment.sha256)
    expect(new TextDecoder().decode(entry[1])).not.toContain("contenu")
    expect(await readAttachment(files, attachment)).toEqual(BYTES)
  })

  test("tient pour absent un fichier abîmé ou écrit avec une autre clé", async () => {
    const contents = new Map<string, Uint8Array>()
    const vault = await deriveVault(generateMasterKey())
    files = withFileEncryption(createRawMemoryStore(contents), vault)
    const attachment = await add()
    for (const sealed of contents.values()) sealed[20] = (sealed[20] ?? 0) ^ 1
    expect(await readAttachment(files, attachment)).toBeNull()
    const other = withFileEncryption(createRawMemoryStore(contents), await deriveVault(generateMasterKey()))
    expect(await readAttachment(other, attachment)).toBeNull()
  })

  test("n'ouvre pas un contenu qui n'est pas celui de la ligne", async () => {
    const attachment = await add()
    await files.put(attachment.sha256, new Uint8Array(BYTES.length))
    expect(await readAttachment(files, attachment)).toBeNull()
  })
})

describe("nettoyage sans relais", () => {
  const DAY_MS = 24 * 60 * 60 * 1000
  const inDays = (days: number) => new Date(Date.now() + days * DAY_MS)

  function clean(now: Date) {
    return syncFiles({ access: directAccess(db), files, remoteOf: async () => null, now })
  }

  test("efface le fichier d'une tâche supprimée après une semaine, pas avant", async () => {
    const attachment = await add()
    await deleteTask(db, taskId)
    await clean(inDays(6))
    expect(await files.has(attachment.sha256)).toBe(true)
    await clean(inDays(8))
    expect(await files.has(attachment.sha256)).toBe(false)
  })

  test("garde un contenu dont une autre ligne a encore besoin", async () => {
    const original = await add()
    const target = await createTask(db, { title: "Partagée", due: null, projectId: null })
    await copyAttachments(db, taskId, target.id)
    await deleteTask(db, taskId)
    await clean(inDays(30))
    expect(await files.has(original.sha256)).toBe(true)
  })

  test("efface un contenu que plus aucune ligne ne cite", async () => {
    const attachment = await add()
    await db.delete(attachments)
    await clean(new Date())
    expect(await files.has(attachment.sha256)).toBe(false)
  })
})
