import { describe, expect, test } from "bun:test"
import { type CopiedTask, type ListCopy, withoutEdits } from "./list-copy"
import { applyMergePlan, type MergePlan, mergeListCopies, repairMergedList } from "./list-merge"
import { type Random, randomFrom } from "./test-support/random"
import { blankProject, blankTask, syncedCopies } from "./test-support/todo-family"
import type { FieldClocks, ImportSource } from "./types"

/*
 * One task lived through by a few relatives, whose copies are then brought together in every order, one after the other
 * or without seeing each other. The right answer comes from what happened, never from the engine.
 */

const HOUR = 3_600_000
const START = Date.parse("2026-03-01T08:00:00.000Z")
const at = (hour: number) => new Date(START + hour * HOUR).toISOString()

type Field = "title" | "description" | "priority"
type Values = Partial<Pick<CopiedTask, Field>>

type Relative = {
  name: string
  readAt: number
  edits: { at: number; values: Values }[]
  /** A step added here, and new words for the step that everybody has. */
  ownStep: string | null
  stepEdit: { at: number; title: string } | null
  deletedAt: number | null
}

type Story = {
  relatives: Relative[]
  /** When the task changed at Microsoft, and when it left. */
  changedAt: number | null
  goneAt: number
  sameIds: boolean
}

const OLD = { title: "Lait", description: "", priority: 4 } as const
const NEW = { title: "Lait entier", description: "deux litres", priority: 1 } as const

function hasChanged({ changedAt }: Story, { readAt }: Relative): boolean {
  return changedAt !== null && readAt > changedAt
}

function copyOf(story: Story, relative: Relative): ListCopy {
  const { name, readAt, edits, ownStep, stepEdit, deletedAt } = relative
  const graphId = (id: string) => (story.sameIds ? id : `${name}-${id}`)
  const read = (id: string, extra: Record<string, string>): ImportSource => ({
    provider: "microsoft-todo",
    id: graphId(id),
    importedAt: at(readAt),
    createdAt: at(id === "farine" ? -9 : -10),
    extra,
  })
  const list = `liste de ${name}`
  const row = (id: string, values: Partial<CopiedTask>): CopiedTask => ({
    ...blankTask(`${name}-${id}`, at(readAt)),
    projectId: name,
    ...values,
  })
  const gone = deletedAt === null ? {} : { deletedAt: at(deletedAt) }
  const deletion: FieldClocks = deletedAt === null ? {} : { deletedAt: at(deletedAt) }
  const bread = row("pain", { title: "Pain", source: { ...read("pain", { list }), createdAt: at(-20) } })
  const project = blankProject(name, "Courses", { ...read("liste", { list }), createdAt: undefined }, at(readAt))
  if (readAt >= story.goneAt) return { project, tasks: [bread] }
  const values = Object.assign({}, hasChanged(story, relative) ? NEW : OLD, ...edits.map((edit) => edit.values))
  const clocks = Object.fromEntries(edits.flatMap((edit) => Object.keys(edit.values).map((key) => [key, at(edit.at)])))
  const updatedAt = at(hasChanged(story, relative) ? (story.changedAt ?? 0) : -10)
  const milk = row("lait", {
    ...values,
    ...gone,
    clocks: { ...clocks, ...deletion },
    source: { ...read("lait", { list }), updatedAt },
  })
  const under = { projectId: null, parentId: milk.id, ...gone }
  const step = row("farine", {
    ...under,
    title: stepEdit?.title ?? "Bouteille",
    clocks: { ...(stepEdit ? { title: at(stepEdit.at) } : {}), ...deletion },
    source: read("farine", { task: graphId("lait") }),
  })
  const own = ownStep === null ? [] : [row("ici", { ...under, title: ownStep, clocks: deletion })]
  return { project, tasks: [bread, milk, step, ...own] }
}

type Shown = { title: string; description: string; priority: number; steps: string[] }

function rightAnswer(story: Story): Shown[] {
  const { relatives, goneAt } = story
  const holders = relatives.filter(({ readAt }) => readAt < goneAt)
  const deletedAt = Math.max(
    Number.NEGATIVE_INFINITY,
    ...holders.map((one) => one.deletedAt ?? Number.NEGATIVE_INFINITY),
  )
  const isBack = holders.some((one) => hasChanged(story, one)) && (story.changedAt ?? 0) > deletedAt
  if (Number.isFinite(deletedAt) && !isBack) return []
  // What somebody did before deleting the task went with it.
  const workers = holders.filter((one) => one.deletedAt === null)
  const isWorkedOn = workers.some(({ edits, ownStep, stepEdit }) => edits.length > 0 || ownStep || stepEdit)
  if (holders.length === 0 || (!isWorkedOn && holders.length < relatives.length)) {
    const lastRead = Math.max(...relatives.map(({ readAt }) => readAt))
    if (!holders.some(({ readAt }) => readAt === lastRead)) return []
  }
  const edits = workers.flatMap((one) => one.edits).sort((a, b) => a.at - b.at)
  const read = holders.some((one) => hasChanged(story, one)) ? NEW : OLD
  const { title, description, priority } = Object.assign({}, read, ...edits.map((edit) => edit.values)) as Shown
  const words = workers.flatMap(({ stepEdit }) => stepEdit ?? []).sort((a, b) => b.at - a.at)[0]?.title ?? "Bouteille"
  return [{ title, description, priority, steps: [words, ...workers.flatMap(({ ownStep }) => ownStep ?? [])].sort() }]
}

function shown({ tasks }: ListCopy): Shown[] {
  const alive = tasks.filter(({ deletedAt }) => deletedAt === null)
  return alive
    .filter(({ parentId, title }) => parentId === null && title !== "Pain")
    .map(({ id, title, description, priority }) => {
      const steps = alive.filter(({ parentId }) => parentId === id).map((step) => step.title)
      return { title, description, priority, steps: steps.sort() }
    })
}

function shareOf({ project, tasks }: ListCopy): ListCopy {
  return {
    project: { ...project, id: "partagée", spaceId: "espace" },
    // As the application does: a task that was only mine leaves with nothing, once deleted.
    tasks: tasks
      .filter(({ source, deletedAt }) => source || !deletedAt)
      .map((task) => {
        const row = task.deletedAt === null ? task : withoutEdits(task)
        const parentId = task.parentId && `s-${task.parentId}`
        return { ...row, id: `s-${task.id}`, parentId, projectId: task.projectId && "partagée", spaceId: "espace" }
      }),
  }
}

function changesOf(plan: MergePlan): unknown[] {
  const { project, create, createDeleted, patch, delete: gone } = plan
  return [...(project ? [project] : []), ...create, ...createDeleted, ...patch, ...gone]
}

const merge = (shared: ListCopy, mine: ListCopy) => applyMergePlan(shared, mergeListCopies(shared, mine))

function atOnce(shared: ListCopy, copies: readonly ListCopy[]): ListCopy {
  if (copies.length === 0) return shared
  const synced = copies.map((copy) => merge(shared, copy)).reduce(syncedCopies)
  return applyMergePlan(synced, repairMergedList(synced))
}

function ordersOf<Item>(items: readonly Item[]): Item[][] {
  if (items.length <= 1) return [[...items]]
  return items.flatMap((item, index) =>
    ordersOf([...items.slice(0, index), ...items.slice(index + 1)]).map((rest) => [item, ...rest]),
  )
}

/** The first `known` ones after the one who shares merge in turn, the others at the same moment. */
function join([first, ...others]: readonly ListCopy[], known: number): ListCopy {
  if (!first) throw new Error("aucune copie")
  return atOnce(others.slice(0, known).reduce(merge, shareOf(first)), others.slice(known))
}

function expectRightInEveryOrder(story: Story): void {
  const right = rightAnswer(story)
  const copies = story.relatives.map((relative) => copyOf(story, relative))
  for (const order of ordersOf(copies)) {
    for (let known = 0; known < order.length; known += 1) {
      const list = join(order, known)
      const names = order.map(({ project }) => project.id).join()
      const found = { names, known, shown: shown(list) }
      expect(found).toEqual({ names, known, shown: right })
      expect(changesOf(repairMergedList(list))).toEqual([])
      const again = order.slice(1).reduce(merge, list)
      expect({ names, known, again: shown(again) }).toEqual({ names, known, again: right })
      expect(order.slice(1).flatMap((copy) => changesOf(mergeListCopies(again, copy)))).toEqual([])
    }
  }
}

const reader = (name: string, readAt: number, more: Partial<Relative> = {}): Relative => ({
  name,
  readAt,
  edits: [],
  ownStep: null,
  stepEdit: null,
  deletedAt: null,
  ...more,
})

const NEVER = 1000

describe("supprimée par quelqu'un qui l'avait changée, puis changée dans To Do", () => {
  const deleter = reader("bo", 5, {
    edits: [{ at: 6, values: { title: "Lait de Bo", description: "note de Bo", priority: 2 } }],
    ownStep: "étape de Bo",
    stepEdit: { at: 6, title: "Bouteille de Bo" },
    deletedAt: 7,
  })
  const [early, late] = [reader("ana", 4), reader("cleo", 9)]

  for (const sameIds of [true, false]) {
    test(`elle revient sans ce que cette personne avait écrit, identifiants ${sameIds ? "égaux" : "différents"}`, () => {
      const story = { relatives: [early, deleter, late], changedAt: 8, goneAt: NEVER, sameIds }
      expect(rightAnswer(story)).toEqual([{ ...NEW, steps: ["Bouteille"] }])
      expectRightInEveryOrder(story)
    })

    test(`elle garde ce que les autres ont écrit, identifiants ${sameIds ? "égaux" : "différents"}`, () => {
      const other = reader("dan", 3, { edits: [{ at: 10, values: { priority: 3 } }], ownStep: "étape de Dan" })
      const story = { relatives: [early, deleter, late, other], changedAt: 8, goneAt: NEVER, sameIds }
      expect(rightAnswer(story)).toEqual([{ ...NEW, priority: 3, steps: ["Bouteille", "étape de Dan"] }])
      expectRightInEveryOrder(story)
    })
  }
})

describe("supprimée ici, changée dans To Do, puis supprimée là-bas aussi", () => {
  for (const sameIds of [true, false]) {
    test(`elle ne revient dans aucun ordre, identifiants ${sameIds ? "égaux" : "différents"}`, () => {
      const relatives = [reader("ana", 4), reader("bo", 5, { deletedAt: 7 }), reader("cleo", 9), reader("eve", 12)]
      const story = { relatives, changedAt: 8, goneAt: 11, sameIds }
      expect(rightAnswer(story)).toEqual([])
      expectRightInEveryOrder(story)
    })
  }
})

function randomEdit(random: Random, name: string, after: number): Relative["edits"][number] {
  const title = `Lait de ${name}`
  const all: Values[] = [{ title }, { description: `note de ${name}` }, { priority: 2 }, { title, priority: 3 }]
  return { at: after + 0.25 + random.int(400) / 100, values: random.pick(all) }
}

function randomStory(seed: number): Story {
  const random = randomFrom(seed)
  const relatives = ["ana", "bo", "cleo", "eve"].slice(0, 3 + random.int(2)).map((name, index) => {
    // Never two things at the same moment: nothing would tell which came first.
    const readAt = random.int(14) + index / 10
    const edits = random.chance(0.4) ? [randomEdit(random, name, readAt)] : []
    const ownStep = random.chance(0.15) ? `étape de ${name}` : null
    const stepEdit = random.chance(0.15) ? { at: readAt + 0.51 + index / 100, title: `Bouteille de ${name}` } : null
    const deletedAt = random.chance(0.4) ? readAt + 4.5 + random.int(5) : null
    return reader(name, readAt, { edits, ownStep, stepEdit, deletedAt })
  })
  const deletedAt = Math.min(...relatives.map((one) => one.deletedAt ?? NEVER))
  // Most often after a deletion: that is where the orders are hard to reconcile.
  const isLate = deletedAt < NEVER && random.chance(0.7)
  const changedAt = random.chance(0.85)
    ? (isLate ? Math.floor(deletedAt) + random.int(4) : random.int(13)) + 0.65
    : null
  const goneAt = random.chance(0.6) ? (changedAt ?? 0) + 0.2 + random.int(6) : NEVER
  return { relatives, changedAt, goneAt, sameIds: random.chance(0.5) }
}

describe("histoires tirées au hasard, dans tous les ordres", () => {
  const count = Number(process.env.MERGE_STORIES ?? 60)
  for (let seed = 1; seed <= count; seed += 1) {
    test(`histoire ${seed}`, () => expectRightInEveryOrder(randomStory(seed)))
  }
})
