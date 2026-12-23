import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { attachments, taskOverlays, tasks } from "@tickleaf/db"
import { isNull } from "@tickleaf/db/orm"
import { addAttachment, readAttachment } from "../files/attachments"
import { createMemoryFileStore } from "../files/file-store"
import { syncFiles } from "../files/file-sync"
import { seedUpdateClock } from "../services/clock"
import { archiveProject, listProjects } from "../services/projects"
import { createSection } from "../services/sections"
import { completeTask, createTask, listAllTasks, updateTask } from "../services/tasks"
import {
  addTask,
  closeRelays,
  family,
  invite,
  join,
  onlySpace,
  openRelay,
  type Person,
  person,
  remove,
  sharedList,
  syncAll,
  taskNamed,
  titlesOf,
} from "../test-support/family"
import { readableIn, syncDevice } from "../test-support/space-devices"
import { answerLeftSpace, leaveSpace, listLeftSpaces, listSpaces } from "./index"

const REMINDER = "2030-01-01T08:00:00.000Z"

beforeEach(() => {
  seedUpdateClock(null)
  openRelay()
})

afterEach(() => {
  seedUpdateClock(null)
  closeRelays()
})

async function cardsOf({ db }: Person): Promise<string[]> {
  return (await listLeftSpaces(db)).map(({ name }) => name)
}

async function answer({ db }: Person, keep: boolean): Promise<void> {
  const [left] = await listLeftSpaces(db)
  await answerLeftSpace(db, left?.id ?? "", { keep })
}

async function liveReminders({ db }: Person): Promise<number> {
  return (await db.select().from(taskOverlays).where(isNull(taskOverlays.deletedAt))).length
}

/** Ana removes Bo, who has not heard of it yet. */
async function removedBo() {
  const group = await family()
  await remove(group.ana, "Bo")
  return group
}

describe("groupe dont je ne fais plus partie", () => {
  test("disparaît des listes, et son contenu attend une réponse sans que rien ne parte", async () => {
    const { ana, bo, space } = await removedBo()
    await addTask(bo, "Écrit hors ligne")
    await syncAll(bo, ana)
    expect(await listSpaces(bo.db)).toEqual([])
    expect(await titlesOf(bo)).toEqual([])
    expect(await cardsOf(bo)).toEqual(["Famille"])
    expect(await titlesOf(ana)).toEqual(["Lait", "Pain"])
    expect(await readableIn(bo, await onlySpace(ana))).not.toContain("Écrit hors ligne")
    expect(await readableIn(bo, space)).not.toContain("Écrit hors ligne")
  })

  test("garder une copie rend les listes entières, à moi seul", async () => {
    const { ana, bo, list } = await family()
    const section = await createSection(bo.db, list.id, "Frais")
    const bread = await taskNamed(bo, "Pain")
    await createTask(bo.db, { title: "Complet", due: null, projectId: list.id, parentId: bread.id })
    await updateTask(bo.db, (await taskNamed(bo, "Lait")).id, { sectionId: section.id, reminderAt: REMINDER })
    await completeTask(bo.db, bread.id)
    const old = await sharedList(ana, (await onlySpace(ana)).id, ["Vieille tâche"])
    await completeTask(ana.db, (await taskNamed(ana, "Vieille tâche")).id)
    await archiveProject(ana.db, old.id)
    await syncAll(bo, ana)
    await remove(ana, "Bo")
    await syncAll(bo, ana)
    await answer(bo, true)

    expect(await cardsOf(bo)).toEqual([])
    const [kept] = await listProjects(bo.db)
    expect(kept).toMatchObject({ name: "Courses", spaceId: null })
    const rows = await listAllTasks(bo.db)
    expect(rows.map(({ title }) => title).sort()).toEqual(["Complet", "Lait", "Pain", "Vieille tâche"])
    expect(rows.every(({ spaceId, createdBy, assigneeId }) => !spaceId && !createdBy && !assigneeId)).toBe(true)
    const [breadCopy, milk] = [await taskNamed(bo, "Pain"), await taskNamed(bo, "Lait")]
    expect(breadCopy.completedAt).not.toBeNull()
    expect((await taskNamed(bo, "Complet")).parentId).toBe(breadCopy.id)
    expect(milk).toMatchObject({ reminderAt: REMINDER, projectId: kept?.id })
    expect(milk.sectionId).not.toBeNull()
    await syncAll(bo, ana)
    expect(await titlesOf(bo)).toHaveLength(4)
    expect((await titlesOf(ana)).filter((title) => title === "Lait")).toHaveLength(1)
  })

  test("effacer ne laisse rien sur l’appareil", async () => {
    const { ana, bo } = await family()
    await updateTask(bo.db, (await taskNamed(bo, "Lait")).id, { reminderAt: REMINDER })
    await syncDevice(bo)
    await remove(ana, "Bo")
    await syncDevice(bo)
    expect(await liveReminders(bo)).toBe(1)
    await answer(bo, false)
    await syncDevice(bo)
    expect(await cardsOf(bo)).toEqual([])
    expect(await bo.db.select().from(tasks)).toEqual([])
    expect(await liveReminders(bo)).toBe(0)
    expect(await titlesOf(ana)).toEqual(["Lait", "Pain"])
  })

  test("une réponse vaut pour tous mes appareils, sans doublon", async () => {
    const { ana, bo } = await family()
    const tablet = await person("Bo", { masterKey: bo.masterKey })
    await syncAll(tablet)
    await updateTask(tablet.db, (await taskNamed(tablet, "Lait")).id, { reminderAt: REMINDER })
    await syncAll(tablet, bo)
    await remove(ana, "Bo")
    await syncDevice(bo)
    // The tablet learns it from my own log, before it reads that of the group.
    await syncDevice(tablet)
    expect([await cardsOf(bo), await cardsOf(tablet)]).toEqual([["Famille"], ["Famille"]])
    await answer(tablet, true)
    await syncAll(tablet, bo)
    for (const device of [bo, tablet]) {
      expect(await cardsOf(device)).toEqual([])
      expect(await titlesOf(device)).toEqual(["Lait", "Pain"])
      expect((await taskNamed(device, "Lait")).reminderAt).toBe(REMINDER)
    }
  })

  test("un appareil en retard de plusieurs clés demande aussi", async () => {
    const { ana, bo } = await family()
    const tablet = await person("Bo", { masterKey: bo.masterKey })
    await syncAll(tablet)
    await remove(ana, "Mallory")
    await syncAll(bo, ana)
    await remove(ana, "Bo")
    await syncAll(bo)
    await syncAll(tablet)
    expect(await cardsOf(tablet)).toEqual(["Famille"])
    await answer(bo, false)
    await syncAll(bo, tablet)
    expect(await cardsOf(tablet)).toEqual([])
    expect(await titlesOf(tablet)).toEqual([])
  })

  test("rien n’est demandé à qui part de lui-même, sur aucun de ses appareils", async () => {
    const { ana, bo, space } = await family()
    const tablet = await person("Bo", { masterKey: bo.masterKey })
    await syncAll(tablet)
    await leaveSpace(bo.access, bo.remote, space.id)
    await syncAll(bo, ana, tablet)
    expect([await cardsOf(bo), await cardsOf(tablet)]).toEqual([[], []])
    expect(await titlesOf(tablet)).toEqual([])
  })

  test("ni à qui quittait le groupe au moment où il en était retiré", async () => {
    const { bo, space } = await removedBo()
    await leaveSpace(bo.access, bo.remote, space.id)
    expect(await cardsOf(bo)).toEqual([])
    expect(await titlesOf(bo)).toEqual([])
  })

  test("invité à nouveau avant de répondre, je garde ma copie, les tâches du groupe et mes rappels", async () => {
    const { ana, bo } = await family()
    await updateTask(bo.db, (await taskNamed(bo, "Lait")).id, { reminderAt: REMINDER })
    await syncAll(bo, ana)
    await remove(ana, "Bo")
    await syncAll(bo)
    await join(bo, (await invite(ana)).link)
    await answer(bo, true)
    await syncAll(bo, ana)
    expect(await titlesOf(bo)).toEqual(["Lait", "Lait", "Pain", "Pain"])
    const milks = (await listAllTasks(bo.db)).filter(({ title }) => title === "Lait")
    expect(milks.map(({ reminderAt }) => reminderAt)).toEqual([REMINDER, REMINDER])
    expect(await titlesOf(ana)).toEqual(["Lait", "Pain"])
  })

  test("les fichiers restent sur l’appareil, et suivent la copie", async () => {
    const { ana, bo } = await family()
    const files = createMemoryFileStore()
    const { id } = await taskNamed(bo, "Pain")
    const bytes = new Uint8Array([1, 2, 3])
    await addAttachment(bo.access, files, id, { name: "recette.txt", contentType: "text/plain", bytes })
    await syncAll(bo)
    await remove(ana, "Bo")
    await syncDevice(bo)
    const clean = () => syncFiles({ access: bo.access, files, remoteOf: async () => null })
    await clean()
    await answer(bo, true)
    await clean()
    const [copy] = await bo.db.select().from(attachments)
    expect(copy).toMatchObject({ taskId: (await taskNamed(bo, "Pain")).id, spaceId: null })
    expect(copy && (await readAttachment(files, copy))).toEqual(bytes)
  })
})
