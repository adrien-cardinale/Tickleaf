import { describe, expect, test } from "bun:test"
import { type CopiedTask, type ListCopy, stampOf, WITHHELD, withoutEdits } from "./list-copy"
import { applyMergePlan, mergeListCopies, repairMergedList } from "./list-merge"
import { blankProject, blankTask, runFamily, type Situation, syncedCopies } from "./test-support/todo-family"
import type { ImportSource } from "./types"

type Fields = Partial<Omit<CopiedTask, "source">> & { graphId?: string; source?: Partial<ImportSource> | null }

const day = (date: number, hour = 8) =>
  `2026-03-${String(date).padStart(2, "0")}T${String(hour).padStart(2, "0")}:00:00.000Z`

/** Every field given in `edits` was changed in Tickleaf at that date. */
function edited(date: string, values: Partial<CopiedTask>): Partial<CopiedTask> {
  return { ...values, clocks: Object.fromEntries(Object.keys(values).map((field) => [field, date])) }
}

function copyReadOn(readAt: string, id: string, rows: Record<string, Fields>): ListCopy {
  const read = { provider: "microsoft-todo" as const, importedAt: readAt }
  const tasks = Object.entries(rows).map(([name, { graphId, source, ...fields }], position): CopiedTask => {
    const dated = { ...read, id: graphId ?? `${id}-graph-${name}`, createdAt: day(1, position), ...source }
    const row = { ...blankTask(`${id}-${name}`, readAt), title: name, position, ...fields }
    return { ...row, projectId: row.parentId ? null : id, source: source === null ? null : dated }
  })
  return { project: blankProject(id, "Courses", { ...read, id: `${id}-graph` }, readAt), tasks }
}

const alive = ({ tasks }: ListCopy) => tasks.filter((task) => task.deletedAt === null)
const titles = (list: ListCopy) =>
  alive(list)
    .map((task) => task.title)
    .sort()
const merged = (shared: ListCopy, ...copies: ListCopy[]) =>
  copies.reduce((list, copy) => applyMergePlan(list, mergeListCopies(list, copy)), shared)
const taskNamed = (list: ListCopy, title: string) => alive(list).find((task) => task.title === title)

describe("fusionner sa copie d'une liste partagée", () => {
  test("des identifiants Graph différents ne créent pas de doublon", () => {
    const shared = copyReadOn(day(10), "s", { Lait: {}, Pain: {} })
    const mine = copyReadOn(day(12), "m", { Lait: {}, Pain: {} })
    const plan = mergeListCopies(shared, mine)
    expect(plan.create).toEqual([])
    expect(plan.delete).toEqual([])
    expect([...plan.ids]).toEqual([
      ["m-Lait", "s-Lait"],
      ["m-Pain", "s-Pain"],
    ])
  })

  test("le même identifiant réunit deux tâches renommées", () => {
    const shared = copyReadOn(day(10), "s", { Lait: { graphId: "g" } })
    const mine = copyReadOn(day(12), "m", { "Lait bio": { graphId: "g" } })
    expect(titles(merged(shared, mine))).toEqual(["Lait bio"])
  })

  test("une tâche ajoutée dans To Do depuis la première copie est ajoutée", () => {
    const shared = copyReadOn(day(10), "s", { Lait: {} })
    const mine = copyReadOn(day(12), "m", { Lait: {}, Pain: { source: { createdAt: day(11) } } })
    const plan = mergeListCopies(shared, mine)
    expect(plan.create.map((task) => task.title)).toEqual(["Pain"])
    expect(plan.ids.get("m-Pain")).toBe(plan.create[0]?.id)
  })

  test("une valeur lue plus tard gagne, une valeur modifiée dans Tickleaf gagne toujours", () => {
    const shared = copyReadOn(day(10), "s", { Lait: edited(day(11), { description: "entier" }) })
    const mine = copyReadOn(day(12), "m", { Lait: { description: "demi", due: "2026-03-20" } })
    expect(taskNamed(merged(shared, mine), "Lait")).toMatchObject({ description: "entier", due: "2026-03-20" })
  })

  test("une copie plus ancienne n'écrase rien, sauf par ses modifications", () => {
    const shared = copyReadOn(day(12), "s", { Lait: { description: "demi", priority: 1 } })
    const mine = copyReadOn(day(10), "m", { Lait: { description: "entier", ...edited(day(11), { priority: 2 }) } })
    expect(taskNamed(merged(shared, mine), "Lait")).toMatchObject({ description: "demi", priority: 2 })
  })

  test("modifiée des deux côtés, la dernière modification gagne champ par champ", () => {
    const shared = copyReadOn(day(10), "s", {
      Lait: { description: "a", priority: 1, clocks: { description: day(14), priority: day(15) } },
    })
    const mine = copyReadOn(day(12), "m", {
      Lait: { description: "b", priority: 2, clocks: { description: day(16), priority: day(13) } },
    })
    expect(taskNamed(merged(shared, mine), "Lait")).toMatchObject({ description: "b", priority: 1 })
  })

  test("terminée puis rouverte dans To Do, la tâche est ouverte", () => {
    const shared = copyReadOn(day(10), "s", { Lait: { completedAt: day(9) } })
    const mine = copyReadOn(day(12), "m", { Lait: { completedAt: null } })
    expect(taskNamed(merged(shared, mine), "Lait")?.completedAt).toBeNull()
  })

  test("une répétition avancée dans une copie garde l'échéance la plus récente", () => {
    const recurrence = { unit: "week", interval: 1 } as CopiedTask["recurrence"]
    const shared = copyReadOn(day(10), "s", { Poubelles: { recurrence, due: "2026-03-09" } })
    const mine = copyReadOn(day(17), "m", { Poubelles: { recurrence, due: "2026-03-16" } })
    const result = merged(shared, mine)
    expect(alive(result)).toHaveLength(1)
    expect(taskNamed(result, "Poubelles")?.due).toBe("2026-03-16")
  })

  test("deux titres identiques restent deux tâches", () => {
    const rows = { a: { title: "Lait" }, b: { title: "Lait" } }
    expect(titles(merged(copyReadOn(day(10), "s", rows), copyReadOn(day(12), "m", rows)))).toEqual(["Lait", "Lait"])
  })

  test("le même titre écrit par deux personnes dans Tickleaf reste deux tâches, à demander", () => {
    const shared = copyReadOn(day(10), "s", { Lait: { source: null } })
    const mine = copyReadOn(day(12), "m", { Lait: { source: null } })
    const plan = mergeListCopies(shared, mine)
    expect(titles(applyMergePlan(shared, plan))).toEqual(["Lait", "Lait"])
    expect(plan.ambiguous).toEqual([{ sharedId: "s-Lait", mineId: "m-Lait" }])
  })

  test("une paire confirmée devient une seule tâche", () => {
    const shared = copyReadOn(day(10), "s", { Lait: { source: null } })
    const mine = copyReadOn(day(12), "m", { Lait: { source: null } })
    const plan = mergeListCopies(shared, mine, { same: [{ sharedId: "s-Lait", mineId: "m-Lait" }] })
    expect(titles(applyMergePlan(shared, plan))).toEqual(["Lait"])
    expect(plan.ids.get("m-Lait")).toBe("s-Lait")
  })
})

describe("ce qui disparaît et ce qui reste", () => {
  test("une tâche absente de la lecture la plus récente est supprimée", () => {
    const shared = copyReadOn(day(10), "s", { Lait: {}, Pain: {} })
    const mine = copyReadOn(day(12), "m", { Lait: {} })
    const plan = mergeListCopies(shared, mine)
    expect(plan.delete.map(({ id }) => id)).toEqual(["s-Pain"])
  })

  test("elle reste si quelqu'un y a travaillé dans Tickleaf", () => {
    const shared = copyReadOn(day(10), "s", { Lait: {}, Pain: edited(day(11), { priority: 1 }) })
    expect(titles(merged(shared, copyReadOn(day(12), "m", { Lait: {} })))).toEqual(["Lait", "Pain"])
  })

  test("une copie plus ancienne ne ramène pas une tâche supprimée dans To Do", () => {
    const shared = copyReadOn(day(12), "s", { Lait: {} })
    const mine = copyReadOn(day(10), "m", { Lait: {}, Pain: {} })
    const plan = mergeListCopies(shared, mine)
    expect(plan.create).toEqual([])
    expect(plan.createDeleted.map((task) => task.title)).toEqual(["Pain"])
  })

  test("une lecture incomplète ne supprime rien", () => {
    const shared = copyReadOn(day(10), "s", { Lait: {}, Pain: {} })
    const mine = copyReadOn(day(12), "m", { Lait: {} })
    const partial = { ...mine, project: { ...mine.project, source: { ...mine.project.source, fullReadAt: null } } }
    expect(titles(merged(shared, partial as ListCopy))).toEqual(["Lait", "Pain"])
  })

  test("une suppression dans Tickleaf tient, sauf si To Do a changé après", () => {
    const deletedAt = day(11)
    const shared = (source: Partial<ImportSource>) =>
      copyReadOn(day(10), "s", { Lait: { deletedAt, clocks: { deletedAt }, source } })
    const mine = (updatedAt: string) => copyReadOn(day(14), "m", { Lait: { source: { updatedAt } } })
    expect(titles(merged(shared({ updatedAt: day(2) }), mine(day(2))))).toEqual([])
    expect(titles(merged(shared({ updatedAt: day(2) }), mine(day(13))))).toEqual(["Lait"])
  })

  test("les sous-tâches suivent les mêmes règles que les tâches", () => {
    const steps = (parentId: string, extra: Record<string, Fields>) => ({
      Gâteau: {},
      Farine: { parentId },
      ...extra,
    })
    const shared = copyReadOn(day(10), "s", steps("s-Gâteau", { Sucre: { parentId: "s-Gâteau" } }))
    const mine = copyReadOn(
      day(12),
      "m",
      steps("m-Gâteau", { Beurre: { parentId: "m-Gâteau", source: { createdAt: day(11) } } }),
    )
    const result = merged(shared, mine)
    expect(titles(result)).toEqual(["Beurre", "Farine", "Gâteau"])
    expect(taskNamed(result, "Beurre")?.parentId).toBe("s-Gâteau")
  })
})

describe("ce qui n'appartient qu'à moi", () => {
  test("rappel, jour choisi et lieu ne vont jamais dans la liste partagée", () => {
    const place = { latitude: 48.85, longitude: 2.35, radius: 200, label: "Marché" } as CopiedTask["place"]
    const personal: Partial<CopiedTask> = { reminderAt: day(20), focusDate: "2026-03-20", place }
    const shared = copyReadOn(day(10), "s", { Lait: {} })
    const mine = copyReadOn(day(12), "m", {
      Lait: edited(day(13), personal),
      Pain: { ...edited(day(13), personal), source: { createdAt: day(11) } },
    })
    for (const task of merged(shared, mine).tasks) {
      expect(task).toMatchObject({ reminderAt: null, focusDate: null, place: null })
    }
  })

  test("les copies données ne sont pas modifiées", () => {
    const shared = copyReadOn(day(10), "s", { Lait: {}, Pain: {} })
    const mine = copyReadOn(day(12), "m", { Lait: edited(day(13), { priority: 1 }) })
    const before = JSON.stringify([shared, mine])
    merged(shared, mine)
    expect(JSON.stringify([shared, mine])).toBe(before)
  })

  test("mes sections rejoignent celles du même nom, les autres sont ajoutées", () => {
    const section = (id: string, name: string, projectId: string) => ({
      ...{ id, name, projectId, position: 0, spaceId: null, clocks: {}, deletedAt: null },
      createdAt: day(1),
      updatedAt: day(1),
    })
    const shared = { ...copyReadOn(day(10), "s", { Lait: {} }), sections: [section("s1", "Frais", "s")] }
    const mine = {
      ...copyReadOn(day(12), "m", {
        Lait: edited(day(13), { sectionId: "m1" }),
        Pain: { source: { createdAt: day(11) }, ...edited(day(13), { sectionId: "m2" }) },
      }),
      sections: [section("m1", "frais", "m"), section("m2", "Boulangerie", "m")],
    }
    const plan = mergeListCopies(shared, mine)
    expect(plan.sections.map(({ name, projectId }) => ({ name, projectId }))).toEqual([
      { name: "Boulangerie", projectId: "s" },
    ])
    expect(taskNamed(applyMergePlan(shared, plan), "Lait")?.sectionId).toBe("s1")
    expect(plan.create[0]?.sectionId).toBe(plan.sections[0]?.id)
  })
})

describe("ce que j'ai sorti de la liste", () => {
  const written = edited(day(13), { title: "Montre", description: "Chut" })
  const movedOut = new Set(["m-Cadeau", "m-Surprise"])

  test("la tâche partagée reste, sans ce que j'ai écrit après, et rien n'est créé", () => {
    const shared = copyReadOn(day(10), "s", { Lait: {}, Cadeau: { graphId: "g" } })
    const mine = copyReadOn(day(12), "m", { Lait: {}, Cadeau: { graphId: "g", ...written }, Surprise: {} })
    const plan = mergeListCopies(shared, mine, { movedOut })
    expect(plan).toMatchObject({ create: [], createDeleted: [], delete: [] })
    expect(JSON.stringify([plan.patch, plan.project])).not.toMatch(/Montre|Chut/)
    const result = applyMergePlan(shared, plan)
    expect(titles(result)).toEqual(["Cadeau", "Lait"])
    expect(repairMergedList(result)).toMatchObject({ patch: [], delete: [] })
  })

  test("ce que j'ai écrit sur une tâche avant de la supprimer ne part pas avec elle", () => {
    const deletion = edited(day(14), { deletedAt: day(14) })
    const clocks = { ...written.clocks, ...deletion.clocks }
    const mine = copyReadOn(day(12), "m", {
      Lait: {},
      Cadeau: { graphId: "g", ...written, ...deletion, clocks },
      Brouillon: { source: null, ...written, ...deletion, clocks },
    })
    const plan = mergeListCopies(copyReadOn(day(10), "s", { Lait: {} }), mine)
    expect(plan.create).toEqual([])
    expect(JSON.stringify(plan)).not.toMatch(/Montre|Chut/)
  })

  test("une valeur retenue cède devant toute autre, et ne cache rien de ce qui a été lu", () => {
    const [task] = copyReadOn(day(12), "m", { Cadeau: { due: "2026-03-20", ...written } }).tasks
    if (!task) throw new Error("Tâche absente")
    const plain = withoutEdits(task)
    expect(plain).toMatchObject({ title: "", description: "", due: "2026-03-20" })
    expect(stampOf(plain, "title")).toEqual(WITHHELD)
    expect(withoutEdits(plain)).toBe(plain)
  })
})

describe("copies relues par l'import", () => {
  const withKey = (list: ListCopy, key: string): ListCopy => ({
    ...list,
    project: { ...list.project, source: list.project.source && { ...list.project.source, extra: { list: key } } },
  })
  const from = (key: string): Fields => ({ source: { extra: { list: key } } })

  test("une ligne inchangée, qui garde la date d'une ancienne lecture, n'est pas prise pour supprimée", () => {
    const old = { importedAt: day(5) }
    const shared = copyReadOn(day(12), "s", { Lait: { source: old }, Pain: { source: old } })
    const mine = copyReadOn(day(10), "m", { Lait: {}, Pain: edited(day(11), { priority: 1 }) })
    const result = merged(shared, mine)
    expect(titles(result)).toEqual(["Lait", "Pain"])
    expect(repairMergedList(result)).toMatchObject({ patch: [], delete: [] })
  })

  test("la réparation laisse une liste partagée relue sans changement", () => {
    const shared = merged(copyReadOn(day(8), "s", { Lait: {} }), copyReadOn(day(10), "m", { Lait: {} }))
    const source = shared.project.source && { ...shared.project.source, importedAt: day(20) }
    const reread = { ...shared, project: { ...shared.project, source } }
    expect(repairMergedList(reread)).toMatchObject({ project: null, create: [], patch: [], delete: [] })
  })

  test("une tâche venue d'une autre liste n'est pas prise pour supprimée", () => {
    const shared = withKey(copyReadOn(day(10), "s", { Lait: from("courses"), Vis: from("maison") }), "courses")
    const mine = withKey(copyReadOn(day(12), "m", { Lait: from("courses") }), "courses")
    expect(titles(merged(shared, mine))).toEqual(["Lait", "Vis"])
    expect(titles(merged(mine, shared))).toEqual(["Lait", "Vis"])
  })

  test("les clés qui suivent l'identifiant restent celles de la tâche partagée", () => {
    const shared = copyReadOn(day(10), "s", { Lait: { source: { extra: { list: "a", importance: "low" } } } })
    const mine = copyReadOn(day(12), "m", { Lait: { source: { extra: { list: "b", status: "waiting" } } } })
    expect(taskNamed(merged(shared, mine), "Lait")?.source).toMatchObject({
      id: "s-graph-Lait",
      extra: { list: "a", status: "waiting" },
    })
  })
})

describe("plusieurs proches", () => {
  const shared = copyReadOn(day(10), "s", { Lait: {}, Pain: {} })
  const early = copyReadOn(day(8), "a", { Lait: edited(day(9), { priority: 1 }), Pain: {}, Vis: {} })
  const late = copyReadOn(day(14), "b", { Lait: { description: "demi" }, Thé: { source: { createdAt: day(12) } } })

  test("l'ordre des fusions ne change pas le résultat", () => {
    const [one, other] = [merged(shared, early, late), merged(shared, late, early)]
    expect(titles(one)).toEqual(["Lait", "Thé"])
    expect(titles(other)).toEqual(titles(one))
    expect(taskNamed(one, "Lait")).toMatchObject({ priority: 1, description: "demi" })
    expect(taskNamed(other, "Lait")).toMatchObject({ priority: 1, description: "demi" })
  })

  test("fusionner deux fois ne change plus rien", () => {
    const once = merged(shared, late)
    const again = mergeListCopies(once, late)
    expect(again).toMatchObject({ project: null, create: [], createDeleted: [], patch: [], delete: [], sections: [] })
  })

  test("deux fusions au même moment, hors ligne, donnent le même résultat que l'une après l'autre", () => {
    const synced = syncedCopies(merged(shared, early), merged(shared, late))
    const repaired = applyMergePlan(synced, repairMergedList(synced))
    expect(titles(repaired)).toEqual(["Lait", "Thé"])
    expect(taskNamed(repaired, "Lait")).toMatchObject({ priority: 1, description: "demi" })
  })

  test("deux proches qui ajoutent la même tâche n'en font qu'une", () => {
    const added = { Lait: {}, Pain: {}, Thé: { source: { createdAt: day(12) } } }
    const [first, second] = [copyReadOn(day(13), "a", added), copyReadOn(day(14), "b", added)]
    const synced = syncedCopies(merged(shared, first), merged(shared, second))
    expect(titles(synced)).toEqual(["Lait", "Pain", "Thé"])
  })
})

const SITUATIONS: Record<string, Omit<Situation, "sameIds">> = {
  "à trois": {},
  "sans modification dans Tickleaf": { edits: 0 },
  "à cinq": { members: 5, events: 50 },
  "longue histoire": { events: 90 },
  "lectures incomplètes": { partial: true },
  "copies relues": { reread: true },
  "copies relues, fusions au même moment": { reread: true, simultaneous: true, members: 4 },
  "fusions au même moment": { simultaneous: true, members: 4 },
  "tâches ajoutées ensemble": { bulk: true },
  "jumelles identiques": { identicalTwins: true },
  "répétitions de même date": { repeatsShareCreation: true },
  "tâches venues d'autres listes": { movedIn: true },
  "tâches venues d'autres listes, fusions au même moment": { movedIn: true, simultaneous: true, members: 4 },
}

// MERGE_CASES=2000 bun test list-merge: the full run, with the rates it finds.
const CASES = Number(process.env.MERGE_CASES ?? 20)

/** What To Do does not show cannot be guessed; twins of the same instant can only be told apart by their content. */
function allowedRate(situation: Omit<Situation, "sameIds">, sameIds: boolean): number {
  if (situation.reread) return 0.01
  return !sameIds && (situation.bulk || situation.identicalTwins) ? 0.025 : 0.005
}

describe("familles tirées au hasard", () => {
  for (const [name, situation] of Object.entries(SITUATIONS)) {
    for (const sameIds of [true, false]) {
      test(`${name}, identifiants ${sameIds ? "égaux" : "différents"}`, () => {
        const outcomes = Array.from({ length: CASES }, (_, seed) => runFamily(seed, { ...situation, sameIds }))
        const failed = outcomes.filter((failures) => failures.length > 0)
        const wrong = failed.filter((failures) => failures.some(({ kind }) => !kind.startsWith("indécidable")))
        if (process.env.MERGE_CASES) {
          console.log(
            `${name}, ids ${sameIds ? "égaux" : "différents"} : ${failed.length}/${CASES}, dont décidables ${wrong.length}`,
          )
        }
        expect(wrong.length / CASES).toBeLessThanOrEqual(allowedRate(situation, sameIds))
      }, 600_000)
    }
  }
})

describe("grandes listes", () => {
  test("5 000 tâches se fusionnent bien en dessous de la seconde", () => {
    const rows = Object.fromEntries(
      Array.from({ length: 5000 }, (_, index) => [
        `Tâche ${index}`,
        { source: { createdAt: new Date(index * 1000).toISOString() } },
      ]),
    )
    const [shared, mine] = [copyReadOn(day(10), "s", rows), copyReadOn(day(12), "m", rows)]
    const plan = mergeListCopies(shared, mine)
    // Le meilleur de plusieurs essais : une machine chargée en ralentit un, pas tous.
    const durations = Array.from({ length: 5 }, () => {
      const start = performance.now()
      mergeListCopies(shared, mine)
      return performance.now() - start
    })
    expect(Math.min(...durations)).toBeLessThan(1000)
    expect(plan.create).toEqual([])
    expect(plan.ids.size).toBe(5000)
  }, 60_000)
})
