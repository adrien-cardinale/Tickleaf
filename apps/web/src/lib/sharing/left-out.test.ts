import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { attachments, taskOverlays, tasks } from "@tickleaf/db"
import { isNull } from "@tickleaf/db/orm"
import { addAttachment, readAttachment } from "../files/attachments"
import { createMemoryFileStore } from "../files/file-store"
import { syncFiles } from "../files/file-sync"
import { seedUpdateClock } from "../services/clock"
import { archiveProject, listProjects } from "../services/projects"
import { createSection } from "../services/sections"
import { completeTask, createTask, deleteTask, listAllTasks, updateTask } from "../services/tasks"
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
const LATER = "2030-01-02T08:00:00.000Z"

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

  describe("avec plusieurs appareils", () => {
    async function twoDevices() {
      const group = await family()
      const tablet = await person("Bo", { masterKey: group.bo.masterKey })
      await syncAll(tablet)
      return { ...group, tablet }
    }

    test("garder une copie sur les deux avant qu’ils se parlent ne la double pas", async () => {
      const { ana, bo, tablet } = await twoDevices()
      const { id } = await taskNamed(bo, "Pain")
      await addAttachment(bo.access, createMemoryFileStore(), id, {
        name: "recette.txt",
        contentType: "text/plain",
        bytes: new Uint8Array([1]),
      })
      await createTask(bo.db, { title: "Complet", due: null, projectId: null, parentId: id })
      await syncAll(bo, tablet)
      await remove(ana, "Bo")
      await syncAll(bo)
      await syncAll(tablet)
      await answer(bo, true)
      await answer(tablet, true)
      await syncAll(bo, tablet)
      for (const device of [bo, tablet]) {
        expect(await titlesOf(device)).toEqual(["Complet", "Lait", "Pain"])
        expect(await listProjects(device.db)).toHaveLength(1)
        expect(await device.db.select().from(attachments)).toHaveLength(1)
        expect((await taskNamed(device, "Complet")).parentId).toBe((await taskNamed(device, "Pain")).id)
      }
      expect(await listAllTasks(bo.db)).toEqual(await listAllTasks(tablet.db))
    })

    test("les identifiants d’une copie ne disent rien aux autres personnes du groupe", async () => {
      const { ana, bo, mallory } = await family()
      await remove(ana, "Bo")
      await remove(ana, "Mallory")
      await syncAll(bo, mallory)
      const original = (await taskNamed(ana, "Pain")).id
      await answer(bo, true)
      await answer(mallory, true)
      const ids = [original, (await taskNamed(bo, "Pain")).id, (await taskNamed(mallory, "Pain")).id]
      expect(new Set(ids).size).toBe(3)
    })

    test("les changements que l’autre appareil n’avait pas envoyés rejoignent la copie, champ par champ", async () => {
      const { ana, bo, tablet } = await twoDevices()
      await updateTask(bo.db, (await taskNamed(bo, "Lait")).id, { reminderAt: REMINDER })
      await syncAll(bo, tablet)
      // Offline, the tablet changes a title, a reminder and a deletion, and adds a task.
      const milk = await taskNamed(tablet, "Lait")
      await updateTask(tablet.db, milk.id, { title: "Lait entier", reminderAt: LATER })
      await deleteTask(tablet.db, (await taskNamed(tablet, "Pain")).id)
      await addTask(tablet, "Œufs")
      await remove(ana, "Bo")
      await syncAll(bo)
      await answer(bo, true)
      await updateTask(bo.db, (await taskNamed(bo, "Lait")).id, { description: "2 litres" })
      await syncAll(bo)
      await syncAll(tablet)
      await syncAll(bo, tablet)
      for (const device of [bo, tablet]) {
        expect(await cardsOf(device)).toEqual([])
        expect(await titlesOf(device)).toEqual(["Lait entier", "Œufs"])
        expect(await taskNamed(device, "Lait entier")).toMatchObject({
          description: "2 litres",
          reminderAt: LATER,
          spaceId: null,
        })
      }
    })

    test("une tâche supprimée dans le groupe ne revient pas par l’appareil qui ne l’a pas su", async () => {
      const { ana, bo, tablet } = await twoDevices()
      await deleteTask(ana.db, (await taskNamed(ana, "Pain")).id)
      await syncAll(ana, bo)
      await remove(ana, "Bo")
      await syncAll(bo, tablet)
      await answer(bo, true)
      await syncAll(bo, tablet, bo)
      for (const device of [bo, tablet]) expect(await titlesOf(device)).toEqual(["Lait"])
    })

    test("ce qui a été fait dans la copie depuis n’est pas défait", async () => {
      const { ana, bo, tablet } = await twoDevices()
      await addTask(tablet, "Œufs")
      await remove(ana, "Bo")
      await syncAll(bo)
      await answer(bo, true)
      await updateTask(bo.db, (await taskNamed(bo, "Lait")).id, { title: "Lait cru", projectId: null })
      await deleteTask(bo.db, (await taskNamed(bo, "Pain")).id)
      await syncAll(bo)
      await syncAll(tablet)
      await syncAll(bo, tablet)
      for (const device of [bo, tablet]) {
        expect(await titlesOf(device)).toEqual(["Lait cru", "Œufs"])
        expect((await taskNamed(device, "Lait cru")).projectId).toBeNull()
      }
    })

    test("une réponse déjà donnée vaut aussi pour l’appareil qui apprend la nouvelle du groupe", async () => {
      const { ana, bo, tablet } = await twoDevices()
      await addTask(tablet, "Œufs")
      await remove(ana, "Bo")
      await syncAll(bo)
      await answer(bo, true)
      await syncAll(bo)
      await tablet.engine.syncLog((await onlySpace(tablet)).id)
      expect(await cardsOf(tablet)).toEqual(["Famille"])
      await syncAll(tablet, bo)
      expect(await cardsOf(tablet)).toEqual([])
      expect(await titlesOf(bo)).toEqual(["Lait", "Pain", "Œufs"])
    })

    test("effacé ailleurs, l’appareil qui a des changements jamais envoyés le dit et demande encore", async () => {
      const { ana, bo, tablet } = await twoDevices()
      await addTask(tablet, "Œufs")
      await remove(ana, "Bo")
      await syncAll(bo)
      await answer(bo, false)
      await syncAll(bo)
      await syncAll(tablet)
      expect(await listLeftSpaces(tablet.db)).toMatchObject([{ name: "Famille", isErasedElsewhere: true }])
      expect(await titlesOf(tablet)).toEqual([])
      await answer(tablet, true)
      await syncAll(tablet, bo)
      for (const device of [bo, tablet]) {
        expect(await cardsOf(device)).toEqual([])
        expect(await titlesOf(device)).toEqual(["Lait", "Pain", "Œufs"])
      }
    })

    test("rien n’est demandé quand l’app s’est fermée juste après mon départ", async () => {
      const { ana, bo, tablet, space } = await twoDevices()
      await leaveSpace(bo.access, bo.remote, space.id)
      // Bo's phone says nothing in its own log: the tablet only hears of it from the group.
      await syncAll(ana)
      expect((await onlySpace(ana)).id).not.toBe(space.id)
      await syncAll(tablet)
      expect(await cardsOf(tablet)).toEqual([])
      expect(await listSpaces(tablet.db)).toEqual([])
    })
  })
})
