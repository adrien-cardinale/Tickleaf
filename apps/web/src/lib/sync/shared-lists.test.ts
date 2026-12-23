import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { taskOverlays } from "@tickleaf/db"
import { eq } from "@tickleaf/db/orm"
import { addAttachment, removeAttachment } from "../files/attachments"
import { loadAttachment } from "../files/file-download"
import type { FileContext } from "../files/file-logs"
import { createMemoryFileStore } from "../files/file-store"
import { syncFiles } from "../files/file-sync"
import { seedUpdateClock } from "../services/clock"
import { createProject } from "../services/projects"
import {
  completeTask,
  createTask,
  deleteTask,
  listAllTasks,
  restoreTasks,
  setFocus,
  updateTask,
} from "../services/tasks"
import { acceptInvite, createInvite, createSpace, listSpaces, shareProject, spaceVault } from "../sharing"
import { type Device, openDevice, SERVER_URL, syncDevice } from "../test-support/space-devices"
import { openTestRelay, type TestRelay } from "../test-support/sync-relay"

// The services, the sharing and the synchronization together, as the app runs them, on the real relay.

let relay: TestRelay
let ana: Device
let bo: Device

const newDevice = (masterKey?: Uint8Array) => openDevice((url, init) => relay.fetch(url, init), masterKey)

async function syncAll(...devices: Device[]): Promise<void> {
  for (let round = 0; round < 3; round += 1) for (const device of devices) await syncDevice(device)
}

async function openFamily(): Promise<{ projectId: string }> {
  const { db, masterKey } = ana
  const space = await createSpace(db, { name: "Famille", memberName: "Ana", serverUrl: SERVER_URL, masterKey })
  const project = await createProject(db, "Maison")
  const shared = await shareProject(db, project.id, space.id)
  await syncDevice(ana)
  const { link } = await createInvite(ana.remote, space, { inviterName: "Ana" })
  await acceptInvite(bo.access, bo.remote, link, "Bo")
  await syncAll(bo, ana)
  return { projectId: shared.id }
}

async function taskOf({ db }: Device, id: string) {
  const task = (await listAllTasks(db)).find((candidate) => candidate.id === id)
  if (!task) throw new Error("tâche absente")
  return task
}

beforeEach(async () => {
  seedUpdateClock(null)
  relay = openTestRelay()
  ana = await newDevice()
  bo = await newDevice()
})
afterEach(() => {
  seedUpdateClock(null)
  relay.store.close()
})

describe("tâches partagées", () => {
  test("deux personnes changent deux champs de la même tâche hors ligne : rien n'est perdu", async () => {
    const { projectId } = await openFamily()
    const { id } = await createTask(ana.db, { title: "Gâteau", due: "2026-05-01", projectId })
    await syncAll(ana, bo)
    await updateTask(ana.db, id, { title: "Gâteau au chocolat", labels: ["fête"] })
    await updateTask(bo.db, id, { due: "2026-05-02", priority: 1 })
    await syncAll(bo, ana)
    for (const device of [ana, bo])
      expect(await taskOf(device, id)).toMatchObject({
        title: "Gâteau au chocolat",
        labels: ["fête"],
        due: "2026-05-02",
        priority: 1,
      })
  })

  test("annuler mon changement ne défait pas celui d'un proche", async () => {
    const { projectId } = await openFamily()
    const { id } = await createTask(ana.db, { title: "Gâteau", due: null, projectId })
    await syncAll(ana, bo)
    const before = await updateTask(ana.db, id, { title: "Tarte" })
    await updateTask(bo.db, id, { description: "Sans noix" })
    await syncAll(bo, ana)
    await restoreTasks(ana.db, [before])
    await syncAll(ana, bo)
    for (const device of [ana, bo])
      expect(await taskOf(device, id)).toMatchObject({ title: "Gâteau", description: "Sans noix" })
  })

  test("supprimer, puis rétablir après un changement d'un proche, garde ce changement", async () => {
    const { projectId } = await openFamily()
    const { id } = await createTask(ana.db, { title: "Gâteau", due: null, projectId })
    await syncAll(ana, bo)
    const deleted = await deleteTask(ana.db, id)
    await updateTask(bo.db, id, { title: "Tarte" })
    await syncAll(ana, bo)
    expect((await listAllTasks(bo.db)).map((task) => task.id)).not.toContain(id)
    await restoreTasks(ana.db, deleted)
    await syncAll(ana, bo)
    for (const device of [ana, bo]) expect(await taskOf(device, id)).toMatchObject({ title: "Tarte" })
  })
})

describe("rappels personnels quand un proche déplace l'échéance", () => {
  const REMINDER = "2026-05-01T07:00:00.000Z"
  const MOVED = "2026-05-08T07:00:00.000Z"

  async function weeklyTask(): Promise<string> {
    const { projectId } = await openFamily()
    const recurrence = { unit: "week", interval: 1 } as const
    const { id } = await createTask(ana.db, { title: "Poubelles", due: "2026-05-01", projectId, recurrence })
    await syncAll(ana, bo)
    return id
  }

  async function overlayOf({ db }: Device, id: string) {
    const [overlay] = await db.select().from(taskOverlays).where(eq(taskOverlays.id, id))
    return overlay
  }

  test("terminer une tâche qui se répète déplace le rappel de chacun, sur tous ses appareils", async () => {
    const id = await weeklyTask()
    const tablet = await newDevice(bo.masterKey)
    await updateTask(bo.db, id, { reminderAt: REMINDER })
    await updateTask(ana.db, id, { reminderAt: "2026-05-01T18:00:00.000Z" })
    await syncAll(ana, bo, tablet)
    await completeTask(ana.db, id, "2026-05-01")
    await syncAll(ana, bo, tablet)
    expect(await taskOf(ana, id)).toMatchObject({ due: "2026-05-08", reminderAt: "2026-05-08T18:00:00.000Z" })
    for (const device of [bo, tablet]) {
      expect(await taskOf(device, id)).toMatchObject({ due: "2026-05-08", reminderAt: MOVED })
      expect((await overlayOf(device, id))?.syncVersion).not.toBeNull()
    }
    expect(await overlayOf(bo, id)).toEqual({
      ...(await overlayOf(tablet, id)),
      syncVersion: expect.any(Number),
    } as never)
  })

  test("ne touche pas à un rappel choisi depuis, ni à une tâche sans rappel", async () => {
    const id = await weeklyTask()
    const tablet = await newDevice(bo.masterKey)
    await updateTask(bo.db, id, { reminderAt: REMINDER })
    await syncAll(bo, tablet, ana)
    await completeTask(ana.db, id, "2026-05-01")
    await syncDevice(ana)
    await syncDevice(bo)
    const chosen = "2026-05-07T20:00:00.000Z"
    await updateTask(bo.db, id, { reminderAt: chosen })
    await syncAll(bo, tablet, ana)
    for (const device of [bo, tablet]) expect((await taskOf(device, id)).reminderAt).toBe(chosen)
    expect((await taskOf(ana, id)).reminderAt).toBeNull()
    expect(await overlayOf(ana, id)).toBeUndefined()
  })

  test("le nouveau rappel part sans attendre la prochaine modification", async () => {
    const id = await weeklyTask()
    const live = await openDevice((url, init) => relay.fetch(url, init), bo.masterKey, true, {
      pushDelays: { personalMs: 10, sharedMs: 10 },
    })
    await updateTask(bo.db, id, { reminderAt: REMINDER })
    await syncAll(bo, live)
    await completeTask(ana.db, id, "2026-05-01")
    await syncDevice(ana)
    const [space] = await listSpaces(live.db)
    await live.engine.syncLog(space?.id ?? "")
    const { userId } = bo.vault.credentials
    const before = relay.store.status(userId).lastSeq
    for (let tries = 0; relay.store.status(userId).lastSeq === before && tries < 200; tries += 1) await Bun.sleep(10)
    await live.engine.stop()
    await bo.engine.syncLog(null)
    expect((await overlayOf(bo, id))?.reminderAt).toBe(MOVED)
  })

  test("le focus et le rappel ne quittent toujours pas les appareils de chacun", async () => {
    const id = await weeklyTask()
    await setFocus(bo.db, [id], "2026-05-01")
    await updateTask(bo.db, id, { reminderAt: REMINDER })
    await syncAll(bo, ana)
    expect(await taskOf(ana, id)).toMatchObject({ focusDate: null, reminderAt: null })
  })
})

describe("relais aux inscriptions fermées", () => {
  let directory: string

  beforeEach(async () => {
    directory = mkdtempSync(join(tmpdir(), "tickleaf-shared-"))
    const path = join(directory, "relay.db")
    relay.store.close()
    relay = openTestRelay({}, path)
    await createTask(ana.db, { title: "Personnelle", due: null, projectId: null })
    await syncDevice(ana)
    relay.store.close()
    relay = openTestRelay({ allowSignup: false }, path)
  })
  afterEach(() => rmSync(directory, { recursive: true, force: true }))

  test("un compte connu partage une liste et invite un proche qui n'a pas de compte", async () => {
    bo = await openDevice((url, init) => relay.fetch(url, init), undefined, false)
    const { projectId } = await openFamily()
    const { id } = await createTask(bo.db, { title: "Pain", due: null, projectId })
    await syncAll(bo, ana)
    expect(await taskOf(ana, id)).toMatchObject({ title: "Pain" })
  })

  test("un inconnu ne peut ni partager, ni inviter", async () => {
    const { db, masterKey } = bo
    const space = await createSpace(db, { name: "Squat", memberName: "Bo", serverUrl: SERVER_URL, masterKey })
    await expect(bo.remote.syncSpace?.(space.id)).rejects.toThrow()
    await expect(createInvite(bo.remote, space, { inviterName: "Bo" })).rejects.toThrow()
    expect(relay.store.status(space.id).lastSeq).toBe(0)
  })
})

describe("fichiers joints", () => {
  function filesOf(device: Device): FileContext {
    return {
      access: device.access,
      files: createMemoryFileStore(),
      remoteOf: async (spaceId) => {
        const space = (await device.access(listSpaces)).find((candidate) => candidate.id === spaceId)
        const vault = space ? await spaceVault(space) : device.vault
        return { serverUrl: SERVER_URL, vault, fetch: (url, init) => relay.fetch(url, init), retryDelaysMs: [0] }
      },
    }
  }

  test("la ligne voyage par le journal, un proche ouvre le fichier, et sa suppression suit", async () => {
    const { projectId } = await openFamily()
    const { id } = await createTask(ana.db, { title: "Facture", due: null, projectId })
    const [anaFiles, boFiles] = [filesOf(ana), filesOf(bo)]
    const bytes = crypto.getRandomValues(new Uint8Array(5000))
    const file = { name: "facture.pdf", contentType: "application/pdf", bytes }
    const { id: fileId } = await addAttachment(ana.access, anaFiles.files, id, file)
    expect(await ana.engine.syncAll()).toMatchObject({ ok: true, report: { attachments: 1 } })
    await syncFiles(anaFiles)
    expect(await bo.engine.syncAll()).toMatchObject({ ok: true, report: { attachments: 1 } })
    const received = await bo.db.query.attachments.findFirst()
    if (!received) throw new Error("ligne absente")
    expect(received).toMatchObject({ id: fileId, taskId: id, name: "facture.pdf" })
    expect(await loadAttachment(boFiles, received)).toEqual(bytes)
    await removeAttachment(bo.db, fileId)
    await syncAll(bo, ana)
    expect((await ana.db.query.attachments.findFirst())?.deletedAt).not.toBeNull()
  })
})
