import { describe, expect, test } from "bun:test"
import type { CopiedTask, ListCopy } from "./list-copy"
import { doubtfulLists, matchLists } from "./list-match"
import { type MatchResult, runAccount } from "./test-support/todo-account"
import { blankProject, blankTask } from "./test-support/todo-family"

type Item = { title: string; day: number; graphId?: string; deleted?: boolean }

const READ_AT = "2026-03-20T10:00:00.000Z"

function listCopy(id: string, name: string, items: readonly Item[], graphId = `graph-${id}`): ListCopy {
  const source = { provider: "microsoft-todo" as const, id: graphId, importedAt: READ_AT }
  const tasks = items.map(({ title, day, graphId: taskId, deleted }, position): CopiedTask => {
    const createdAt = `2026-03-${String(day).padStart(2, "0")}T08:00:00.000Z`
    const deletedAt = deleted ? "2026-03-21T10:00:00.000Z" : null
    return {
      ...blankTask(`${id}-${position}`, READ_AT),
      title,
      position,
      projectId: id,
      deletedAt,
      clocks: deletedAt ? { deletedAt } : {},
      source: { ...source, id: taskId ?? `graph-${id}-${position}`, createdAt },
    }
  })
  return { project: blankProject(id, name, source, READ_AT), tasks }
}

const GROCERIES = [
  { title: "Lait", day: 1 },
  { title: "Pain", day: 2 },
  { title: "Œufs", day: 3 },
]

describe("reconnaître une liste déjà partagée", () => {
  test("le même identifiant suffit, même renommée et vidée", () => {
    const mine = listCopy("a", "Courses", GROCERIES, "graph-liste")
    const shared = listCopy("b", "Marché", [], "graph-liste")
    expect(matchLists([mine], [shared])).toEqual([
      { mineId: "a", sharedId: "b", confidence: 1, reason: "same-id", commonTasks: 0 },
    ])
  })

  test("des identifiants différents n'empêchent pas de reconnaître une liste renommée", () => {
    const [match] = matchLists([listCopy("a", "Courses", GROCERIES)], [listCopy("b", "Marché", GROCERIES)])
    expect(match).toMatchObject({ sharedId: "b", reason: "same-tasks", commonTasks: 3 })
    expect(match?.confidence).toBeGreaterThan(0.9)
  })

  test("deux listes du même nom sans tâche commune ne sont jamais réunies", () => {
    const other = [
      { title: "Lait", day: 4 },
      { title: "Pain", day: 5 },
      { title: "Œufs", day: 6 },
    ]
    expect(matchLists([listCopy("a", "Courses", GROCERIES)], [listCopy("b", "Courses", other)])).toEqual([])
  })

  test("une tâche déplacée d'une liste à l'autre ne suffit pas à les réunir", () => {
    const mine = listCopy("a", "Maison", [...GROCERIES, { title: "Vis", day: 7 }])
    const shared = listCopy("b", "Bricolage", [
      { title: "Vis", day: 7 },
      { title: "Peinture", day: 8 },
      { title: "Clous", day: 9 },
    ])
    expect(matchLists([mine], [shared])).toEqual([])
  })

  test("une copie de la liste dans To Do n'est pas la liste", () => {
    const duplicated = GROCERIES.map(({ title }) => ({ title, day: 12 }))
    const matches = matchLists(
      [listCopy("copie", "Courses", duplicated), listCopy("a", "Courses", GROCERIES)],
      [listCopy("b", "Courses", GROCERIES)],
    )
    expect(matches.map(({ mineId }) => mineId)).toEqual(["a"])
  })

  test("les tâches supprimées depuis comptent encore comme communes", () => {
    const shared = listCopy(
      "b",
      "Marché",
      GROCERIES.map((item) => ({ ...item, deleted: true })),
    )
    expect(matchLists([listCopy("a", "Courses", GROCERIES)], [shared])).toHaveLength(1)
  })

  test("une liste faite dans Tickleaf n'est jamais proposée", () => {
    const mine = listCopy("a", "Courses", [])
    const born = { project: { ...mine.project, id: "b", source: null }, tasks: [] }
    expect(matchLists([mine], [born])).toEqual([])
    expect(doubtfulLists([mine], [born])).toEqual([])
  })

  test("deux listes vides du même nom sont à demander, pas à réunir", () => {
    const [mine, shared] = [listCopy("a", "Courses", []), listCopy("b", "Courses", [])]
    expect(matchLists([mine], [shared])).toEqual([])
    expect(doubtfulLists([mine], [shared])).toEqual([{ mineId: "a", sharedId: "b" }])
  })

  test("l'ordre des listes ne change rien", () => {
    const mine = [listCopy("a", "Courses", GROCERIES), listCopy("c", "Vacances", [{ title: "Valise", day: 9 }])]
    const shared = [listCopy("d", "Vacances", [{ title: "Valise", day: 9 }]), listCopy("b", "Marché", GROCERIES)]
    const pairs = (matches: ReturnType<typeof matchLists>) => new Set(matches.map((m) => `${m.mineId}/${m.sharedId}`))
    const expected = new Set(["a/b", "c/d"])
    expect(pairs(matchLists(mine, shared))).toEqual(expected)
    expect(pairs(matchLists(mine.toReversed(), shared.toReversed()))).toEqual(expected)
  })
})

function total(cases: number, sameIds: boolean): MatchResult {
  const sum = { provable: 0, missed: 0, asked: 0, wrong: 0, silent: 0 }
  for (let seed = 0; seed < cases; seed += 1) {
    const result = runAccount(seed, sameIds)
    for (const key of Object.keys(sum) as (keyof MatchResult)[]) sum[key] += result[key]
  }
  return sum
}

describe("comptes tirés au hasard", () => {
  const cases = Number(process.env.MERGE_CASES ?? 400)

  test("avec les mêmes identifiants, aucune liste commune n'est manquée", () => {
    const { provable, missed, wrong } = total(cases, true)
    expect(missed).toBe(0)
    expect(wrong / provable).toBeLessThan(0.005)
  })

  test("avec des identifiants différents, une liste manquée est toujours demandée ou presque", () => {
    const { provable, missed, asked, wrong } = total(cases, false)
    expect((missed - asked) / provable).toBeLessThan(0.002)
    expect(wrong / provable).toBeLessThan(0.006)
  })
})
