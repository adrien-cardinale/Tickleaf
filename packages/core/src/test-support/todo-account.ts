import type { ListCopy } from "../list-copy"
import { doubtfulLists, matchLists } from "../list-match"
import { type Random, randomFrom } from "./random"
import { blankProject, blankTask } from "./todo-family"

/*
 * Two relatives with several To Do lists each, some in common, read at different times. The names are often the same,
 * lists get renamed or duplicated, tasks move from one to another: which lists are the same is known from the start.
 */

type Item = { uid: string; createdAt: number; title: string; completedAt: number | null }
type List = { uid: string; name: string; owners: "both" | "first" | "second"; items: Item[] }

export type MatchResult = {
  /** Lists in common that still share a task: nothing else can prove that they are the same. */
  provable: number
  missed: number
  /** Among the missed ones, those that the person is asked about. */
  asked: number
  wrong: number
  /** Lists in common without a common task, neither matched nor asked about. */
  silent: number
}

const NAMES = ["Courses", "Tâches", "Vacances", "Maison"]
const WORDS = ["Lait", "Pain", "Valise", "Peinture", "Œufs", "Billets", "Beurre", "Vis"]
const DAY = 86_400_000
const START = Date.parse("2026-01-05T08:00:00.000Z")

const iso = (time: number) => new Date(time).toISOString()

class Account {
  now = START
  serial = 0
  readonly lists: List[] = []

  constructor(
    readonly random: Random,
    readonly sameIds: boolean,
  ) {}

  item(): Item {
    this.serial += 1
    this.now += 1 + this.random.int(DAY / 2)
    const title = `${this.random.pick(WORDS)}${this.random.chance(0.4) ? "" : ` ${this.random.int(30)}`}`
    return { uid: `t${this.serial}`, createdAt: this.now, title, completedAt: null }
  }

  addList(): void {
    this.serial += 1
    const owners = this.random.pick(["both", "both", "first", "second"] as const)
    const items = Array.from({ length: this.random.int(9) }, () => this.item())
    this.lists.push({ uid: `l${this.serial}`, name: this.random.pick(NAMES), owners, items })
  }

  duplicateList(list: List): void {
    this.serial += 1
    this.now += DAY / 24
    const items = list.items.map((item, index) => {
      this.serial += 1
      return { ...item, uid: `t${this.serial}`, createdAt: this.now + index }
    })
    const name = this.random.chance(0.5) ? list.name : `${list.name} (1)`
    this.lists.push({ uid: `l${this.serial}`, name, owners: this.random.pick(["both", "first", "second"]), items })
  }

  moveItem(from: List): void {
    const target = this.random.pick(this.lists)
    const [item] = from.items.splice(this.random.int(from.items.length), 1)
    this.serial += 1
    if (item) target.items.push({ ...item, uid: `t${this.serial}` })
  }

  live(events: number): void {
    for (let index = 0; index < events; index += 1) {
      this.now += this.random.int(DAY / 4)
      const list = this.random.pick(this.lists)
      const action = this.random.int(20)
      if (action === 0) list.name = this.random.pick([...NAMES, "Marché", "Été"])
      else if (action === 1) this.duplicateList(list)
      else if (action === 2) this.moveItem(list)
      else if (action <= 9) list.items.push(this.item())
      else if (list.items.length > 0) {
        const item = this.random.pick(list.items)
        if (action <= 12) list.items.splice(list.items.indexOf(item), 1)
        else if (action <= 15) item.title = `${this.random.pick(WORDS)} ${this.random.int(30)}`
        else item.completedAt = item.completedAt === null ? this.now : null
      }
    }
  }

  copy(list: List, reader: string): ListCopy {
    const suffix = this.sameIds ? "" : `-${reader}`
    const source = { provider: "microsoft-todo" as const, id: `${list.uid}${suffix}`, importedAt: iso(this.now) }
    const tasks = list.items.map((item, position) => ({
      ...blankTask(`${reader}-${item.uid}`, iso(this.now)),
      title: item.title,
      position,
      projectId: `${reader}-${list.uid}`,
      completedAt: item.completedAt === null ? null : iso(item.completedAt),
      source: { ...source, id: `${item.uid}${suffix}`, createdAt: iso(item.createdAt) },
    }))
    return { project: blankProject(`${reader}-${list.uid}`, list.name, source, iso(this.now)), tasks }
  }

  read(reader: "first" | "second"): ListCopy[] {
    this.now += DAY / 24
    return this.lists
      .filter(({ owners }) => owners === "both" || owners === reader)
      .map((list) => this.copy(list, reader))
  }

  /** What happened in Tickleaf before the other one joins. */
  workHere(copy: ListCopy): void {
    for (const task of copy.tasks) {
      const at = iso(this.now + 1000)
      if (this.random.chance(0.1)) Object.assign(task, { deletedAt: at, clocks: { deletedAt: at } })
      else if (this.random.chance(0.12)) Object.assign(task, { title: "Autre chose", clocks: { title: at } })
    }
    if (this.random.chance(0.3))
      copy.tasks.push({ ...blankTask(`${copy.project.id}-new`, iso(this.now)), title: "Lait" })
    if (this.random.chance(0.15)) copy.project.name = this.random.pick(NAMES)
  }
}

function uidOf(id: string): string {
  return id.split("-")[1] ?? ""
}

function shareTask(mine: ListCopy, shared: ListCopy): boolean {
  const known = new Set(shared.tasks.map((task) => uidOf(task.id)))
  return mine.tasks.some((task) => task.source !== null && known.has(uidOf(task.id)))
}

export function runAccount(seed: number, sameIds: boolean): MatchResult {
  const random = randomFrom(seed)
  const account = new Account(random, sameIds)
  for (let index = 0; index < 3 + random.int(4); index += 1) account.addList()
  account.live(random.int(20))
  const [early, late] = random.shuffled(["first", "second"] as const)
  if (!early || !late) throw new Error("impossible")
  const before = account.read(early)
  account.live(random.int(40))
  const after = account.read(late)
  const [mine, others] = random.chance(0.5) ? [before, after] : [after, before]
  const shared = others.filter(() => random.chance(0.8))
  for (const copy of [...mine, ...shared]) account.workHere(copy)

  const matches = new Map(matchLists(mine, shared).map(({ mineId, sharedId }) => [mineId, sharedId]))
  const doubts = new Set(doubtfulLists(mine, shared).map(({ mineId, sharedId }) => `${mineId}/${sharedId}`))
  const result = { provable: 0, missed: 0, asked: 0, wrong: 0, silent: 0 }
  for (const [mineId, sharedId] of matches) if (uidOf(mineId) !== uidOf(sharedId)) result.wrong += 1
  for (const copy of mine) {
    const same = shared.find((other) => uidOf(other.project.id) === uidOf(copy.project.id))
    if (!same) continue
    const isFound = matches.get(copy.project.id) === same.project.id
    const isAsked = doubts.has(`${copy.project.id}/${same.project.id}`)
    if (sameIds || shareTask(copy, same)) {
      result.provable += 1
      if (!isFound) result.missed += 1
      if (!isFound && isAsked) result.asked += 1
    } else if (!isFound && !isAsked) result.silent += 1
  }
  return result
}
