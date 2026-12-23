import { type CopiedTask, type ListCopy, withoutEdits } from "../list-copy"
import { applyMergePlan, type MergePlan, mergeListCopies, repairMergedList } from "../list-merge"
import type { Recurrence } from "../recurrence"
import type { FieldClocks, ImportSource, Priority, TaskLink } from "../types"
import { type Random, randomFrom } from "./random"

/*
 * A To Do list living its life, copied at different moments by the members of a family, who then work in Tickleaf and
 * merge. Everything that happens is written down apart from the copies: the right answer is computed from that record
 * alone, all copies at once, without anything from the merge engine.
 */

export type Situation = {
  /** Whether two members see the same Graph ids. */
  sameIds: boolean
  members?: number
  /** Several tasks added at the very same instant. */
  bulk?: boolean
  /** Tasks added together with the same title: nothing but their content tells them apart. */
  identicalTwins?: boolean
  /** The completed occurrence of a repeating task keeps the creation date of the series. */
  repeatsShareCreation?: boolean
  /** Some copies were not read to the end. */
  partial?: boolean
  /** Copies read twice, where a row that did not change keeps the date of the first reading. */
  reread?: boolean
  /** Several members merge from the same state of the shared list, without seeing each other. */
  simultaneous?: boolean
  events?: number
  /** Edits in Tickleaf, before and after merging. */
  edits?: number
  deletions?: boolean
  /** Tasks brought into a copy from another list of the same person. */
  movedIn?: boolean
}

type Values = {
  title: string
  description: string
  due: string | null
  dueTime: string | null
  recurrence: Recurrence | null
  priority: Priority
  completedAt: string | null
  labels: string[]
  links: TaskLink[]
  position: number
}

type Item = Omit<Values, "position"> & { uid: string; createdAt: number; changedAt: number; steps: Item[] }

type Reading = { at: number; changedAt: number; full: boolean; values: Values; parent: string | null }
/** `by`: the copy where it was made. */
type Edit = { field: keyof Values; value: unknown; at: number; by: string }
type History = {
  uid: string
  parent: string | null
  readings: Reading[]
  edits: Edit[]
  deletions: number[]
  restorations: number[]
  bornHere: { at: number; values: Values; by: string } | null
  /** The copies whose owner deleted the task: what they had done to it goes with the deletion. */
  leftBy: Set<string>
}

type Member = { name: string; copy: ListCopy | null; merged: boolean }

export type Failure = { kind: string; detail: string }

const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE
const WORDS = ["Lait", "Pain", "Œufs", "Beurre", "Pommes", "Riz", "Café", "Savon", "Thé", "Sel"]
const SHARED = "shared-list"
const START = Date.parse("2026-03-01T08:00:00.000Z")

const iso = (time: number) => new Date(time).toISOString()
const day = (time: number) => iso(time).slice(0, 10)

export class Family {
  now = START
  serial = 0
  readonly random: Random
  readonly histories = new Map<string, History>()
  readonly uids = new Map<string, string>()
  readonly items: Item[] = []
  readonly failures: Failure[] = []
  readonly names: { at: number; name: string }[] = []
  readonly nameEdits: { at: number; name: string }[] = []
  readonly listReads: { at: number; full: boolean; name: string }[] = []
  readonly members: Member[]
  listName = "Courses"
  shared: ListCopy | null = null
  /** The copies as merged, to try other orders. */
  readonly copies: ListCopy[] = []
  editedAfterSharing = false

  constructor(
    seed: number,
    readonly situation: Situation,
  ) {
    this.random = randomFrom(seed)
    const count = situation.members ?? 2 + this.random.int(4)
    this.members = Array.from({ length: count }, (_, index) => ({ name: `m${index}`, copy: null, merged: false }))
  }

  id(prefix: string): string {
    this.serial += 1
    return `${prefix}${this.serial}`
  }

  tick(most = 2 * DAY): number {
    this.now += 1 + this.random.int(this.random.chance(0.3) ? 5 * MINUTE : most)
    return this.now
  }

  history(uid: string, parent: string | null): History {
    const known = this.histories.get(uid)
    if (known) return known
    const created = {
      uid,
      parent,
      readings: [],
      edits: [],
      deletions: [],
      restorations: [],
      bornHere: null,
      leftBy: new Set<string>(),
    }
    this.histories.set(uid, created)
    return created
  }

  // --- In Microsoft To Do -------------------------------------------------------------------------------------

  newItem(createdAt: number, title: string): Item {
    return {
      uid: this.id("u"),
      createdAt,
      changedAt: createdAt,
      title,
      description: this.random.chance(0.2) ? `note ${this.random.int(5)}` : "",
      due: this.random.chance(0.3) ? day(createdAt + this.random.int(10) * DAY) : null,
      dueTime: null,
      recurrence: this.random.chance(0.15) ? { unit: "week", interval: 1 } : null,
      priority: this.random.chance(0.2) ? 1 : 4,
      completedAt: null,
      labels: this.random.chance(0.2) ? ["Bio"] : [],
      links: [],
      steps: [],
    }
  }

  title(): string {
    return this.random.chance(0.5) ? this.random.pick(WORDS) : `${this.random.pick(WORDS)} ${this.random.int(99)}`
  }

  addItems(): void {
    const { bulk, identicalTwins } = this.situation
    const createdAt = this.tick()
    const count = bulk || identicalTwins ? 1 + this.random.int(4) : 1
    const title = this.title()
    for (let index = 0; index < count; index += 1) {
      const item = this.newItem(createdAt, identicalTwins && this.random.chance(0.6) ? title : this.title())
      const steps = this.random.chance(0.35) ? 1 + this.random.int(4) : 0
      for (let step = 0; step < steps; step += 1) this.addStep(item, bulk ? createdAt : createdAt + step + 1)
      if (this.random.chance(0.2)) this.items.unshift(item)
      else this.items.push(item)
    }
  }

  addStep(item: Item, createdAt: number): void {
    const step = { ...this.newItem(createdAt, this.title()), description: "", due: null, recurrence: null, labels: [] }
    item.steps.push({ ...step, priority: 4 })
  }

  completeItem(item: Item): void {
    if (item.recurrence === null || item.due === null) {
      item.completedAt = item.completedAt === null ? iso(this.now) : null
      return
    }
    const createdAt = this.situation.repeatsShareCreation ? item.createdAt : this.now
    const steps = item.steps.map((step) => ({ ...step, uid: this.id("u"), createdAt: this.now, changedAt: this.now }))
    const done = { ...item, uid: this.id("u"), createdAt, recurrence: null, completedAt: iso(this.now), steps }
    this.items.push({ ...done, changedAt: this.now })
    item.due = day(Date.parse(item.due) + 7 * DAY)
  }

  changeStep(item: Item): void {
    this.tick()
    const step = item.steps.length > 0 ? this.random.pick(item.steps) : null
    if (step === null || this.random.chance(0.2)) this.addStep(item, this.now)
    else if (this.random.chance(0.5)) step.completedAt = step.completedAt === null ? iso(this.now) : null
    else if (this.random.chance(0.55)) step.title = this.title()
    else if (this.situation.deletions !== false) item.steps.splice(item.steps.indexOf(step), 1)
    if (step) step.changedAt = this.now
    item.changedAt = this.now
  }

  liveInTodo(): void {
    if (this.items.length === 0 || this.random.chance(0.3)) {
      this.addItems()
      return
    }
    if (this.random.chance(0.03)) {
      this.tick()
      this.listName = this.random.pick(["Courses", "Marché", "Supermarché", "À acheter"])
      return
    }
    const item = this.random.pick(this.items)
    if (this.random.chance(0.3)) {
      this.changeStep(item)
      return
    }
    this.tick()
    item.changedAt = this.now
    const action = this.random.int(8)
    if (action <= 1) this.completeItem(item)
    else if (action === 2) item.title = this.title()
    else if (action === 3) item.due = this.random.chance(0.3) ? null : day(this.now + this.random.int(9) * DAY)
    else if (action === 4) item.description = `note ${this.random.int(9)}`
    else if (action === 5) item.priority = item.priority === 1 ? 4 : 1
    else if (action === 6) item.labels = this.random.chance(0.5) ? ["Bio", "Vrac"] : []
    else if (this.situation.deletions !== false) this.items.splice(this.items.indexOf(item), 1)
  }

  // --- Copies -------------------------------------------------------------------------------------------------

  graphId(uid: string, member: Member): string {
    return this.situation.sameIds ? `graph-${uid}` : `graph-${uid}-${member.name}`
  }

  source(item: Item, member: Member, isStep: boolean, firstRead: number): ImportSource {
    const source = {
      provider: "microsoft-todo" as const,
      id: this.graphId(item.uid, member),
      importedAt: iso(Math.max(item.createdAt, item.changedAt) < firstRead ? firstRead : this.now),
    }
    const extra = this.situation.movedIn && !isStep ? { extra: { list: `home-${member.name}` } } : {}
    const dated = { ...source, ...extra, createdAt: iso(item.createdAt) }
    return isStep ? dated : { ...dated, updatedAt: iso(item.changedAt) }
  }

  copyItem(
    item: Item,
    position: number,
    member: Member,
    parent: { id: string; uid: string } | null,
    firstRead: number,
  ) {
    const [parentId, parentUid] = [parent?.id ?? null, parent?.uid ?? null]
    const { uid, createdAt, changedAt, steps, ...content } = item
    const values: Values = structuredClone({ ...content, position })
    const id = this.id(`${member.name}-`)
    this.uids.set(id, uid)
    this.history(uid, parentUid).readings.push({ at: this.now, changedAt, full: true, values, parent: parentUid })
    const row = {
      ...blankTask(id, iso(this.now)),
      ...values,
      parentId,
      source: this.source(item, member, parentId !== null, firstRead),
    }
    if (parentId === null) row.projectId = `${member.name}-list`
    return row
  }

  read(member: Member): void {
    this.tick()
    const full = !(this.situation.partial && this.random.chance(0.5))
    const firstRead = this.situation.reread ? START + this.random.int(this.now - START) : this.now
    const tasks: CopiedTask[] = []
    for (const [position, item] of this.items.entries()) {
      if (!full && this.random.chance(0.4)) continue
      const row = this.copyItem(item, position, member, null, firstRead)
      const steps = item.steps.map((step, index) =>
        this.copyItem(step, index, member, { id: row.id, uid: item.uid }, firstRead),
      )
      tasks.push(row, ...steps)
    }
    const source: ImportSource = {
      provider: "microsoft-todo",
      id: this.graphId("list", member),
      importedAt: iso(this.now),
      ...(full ? {} : { fullReadAt: null }),
      ...(this.situation.movedIn ? { extra: { list: `home-${member.name}` } } : {}),
    }
    this.listReads.push({ at: this.now, full, name: this.listName })
    member.copy = { project: blankProject(`${member.name}-list`, this.listName, source, iso(this.now)), tasks }
  }

  // --- In Tickleaf --------------------------------------------------------------------------------------------

  stampFor(row: { clocks?: FieldClocks }): number {
    this.tick()
    const latest = Math.max(0, ...Object.values(row.clocks ?? {}).map((clock) => Date.parse(clock)))
    this.now = Math.max(this.now, latest + 1)
    return this.now
  }

  set(copy: ListCopy, task: CopiedTask, at: number, changes: Partial<Values>): void {
    const uid = this.uids.get(task.id)
    if (uid === undefined) throw new Error(`tâche inconnue ${task.id}`)
    for (const [name, value] of Object.entries(changes)) {
      const field = name as keyof Values
      if (JSON.stringify(task[field]) === JSON.stringify(value)) continue
      Object.assign(task, { [field]: value })
      task.clocks = { ...task.clocks, [field]: iso(at) }
      this.history(uid, null).edits.push({ field, value, at, by: copy.project.id })
    }
  }

  remove(copy: ListCopy, task: CopiedTask, at: number, uidLogged = true): void {
    task.deletedAt = iso(at)
    task.clocks = { ...task.clocks, deletedAt: iso(at) }
    const history = this.history(this.uids.get(task.id) ?? "", null)
    // In the shared list, nothing tells who had written what.
    if (copy.project.id !== SHARED) history.leftBy.add(copy.project.id)
    // But a step born here and deleted there with its task was seen by the one who deleted it, and only existed here.
    else if (history.bornHere) history.leftBy.add(history.bornHere.by)
    if (uidLogged) history.deletions.push(at)
  }

  restore(copy: ListCopy, task: CopiedTask, at: number): void {
    task.deletedAt = null
    task.clocks = { ...task.clocks, deletedAt: iso(at) }
    const history = this.history(this.uids.get(task.id) ?? "", null)
    history.leftBy.delete(copy.project.id)
    if (copy.project.id === SHARED && history.bornHere) history.leftBy.delete(history.bornHere.by)
    history.restorations.push(at)
  }

  addHere(copy: ListCopy, parent: CopiedTask | null, source: ImportSource | null = null): void {
    const at = this.tick()
    const uid = this.id("u")
    const id = this.id("t")
    const values: Values = { ...blankValues(), title: this.title(), position: 100 + this.serial }
    this.uids.set(id, uid)
    this.history(uid, parent ? (this.uids.get(parent.id) ?? null) : null).bornHere = { at, values, by: copy.project.id }
    copy.tasks.push({
      ...blankTask(id, iso(at)),
      ...values,
      parentId: parent?.id ?? null,
      projectId: parent ? null : copy.project.id,
      source,
      clocks: source ? { projectId: iso(at) } : {},
    })
  }

  /** A task imported from another list, that only its owner has. */
  moveHere(copy: ListCopy): void {
    const importedAt = Date.parse(copy.project.source?.importedAt ?? "")
    const [id, extra] = [this.id("other-"), { list: `private-${copy.project.id}` }]
    const createdAt = iso(START - this.serial * MINUTE)
    this.addHere(copy, null, { provider: "microsoft-todo", id, importedAt: iso(importedAt), createdAt, extra })
  }

  completeHere(copy: ListCopy, task: CopiedTask, at: number): void {
    const steps = copy.tasks.filter((step) => step.parentId === task.id && step.deletedAt === null)
    if (task.recurrence !== null) {
      this.set(copy, task, at, { due: day(Date.parse(task.due ?? iso(at)) + 7 * DAY) })
      for (const step of steps) this.set(copy, step, at, { completedAt: null })
      return
    }
    const completedAt = task.completedAt === null ? iso(at) : null
    this.set(copy, task, at, { completedAt })
    if (completedAt) for (const step of steps) if (!step.completedAt) this.set(copy, step, at, { completedAt })
  }

  workHere(copy: ListCopy): void {
    const alive = copy.tasks.filter((task) => task.deletedAt === null)
    if (this.situation.movedIn && copy.project.id !== SHARED && this.random.chance(0.2)) {
      this.moveHere(copy)
      return
    }
    if (alive.length === 0 || this.random.chance(0.12)) {
      this.addHere(copy, null)
      return
    }
    const task = this.random.pick(alive)
    if (task.parentId === null && this.random.chance(0.1)) {
      this.addHere(copy, task)
      return
    }
    if (this.random.chance(0.03)) {
      this.renameHere(copy)
      return
    }
    const at = this.stampFor(task)
    const action = this.random.int(10)
    if (action <= 2) this.completeHere(copy, task, at)
    else if (action === 3) this.set(copy, task, at, { title: this.title() })
    else if (action === 4) this.set(copy, task, at, { due: day(at + this.random.int(9) * DAY) })
    else if (action === 5) this.set(copy, task, at, { description: `ici ${this.random.int(9)}` })
    else if (action === 6) this.set(copy, task, at, { priority: this.random.pick([1, 2, 3, 4] as const) })
    else if (action === 7) this.set(copy, task, at, { labels: [this.random.pick(WORDS)] })
    else if (action === 8) this.set(copy, task, at, { position: this.random.int(40) })
    else this.removeHere(copy, task, at)
  }

  removeHere(copy: ListCopy, task: CopiedTask, at: number): void {
    if (this.situation.deletions === false) return
    const steps = copy.tasks.filter((step) => step.parentId === task.id && step.deletedAt === null)
    this.remove(copy, task, at)
    for (const step of steps) this.remove(copy, step, at, false)
    if (!this.random.chance(0.15)) return
    const later = this.stampFor(task)
    this.restore(copy, task, later)
    for (const step of steps) this.restore(copy, step, later)
  }

  renameHere(copy: ListCopy): void {
    const at = this.stampFor(copy.project)
    copy.project.name = this.random.pick(["Courses de la semaine", "Provisions"])
    copy.project.clocks = { ...copy.project.clocks, name: iso(at) }
    this.nameEdits.push({ at, name: copy.project.name })
  }

  // --- Merging ------------------------------------------------------------------------------------------------

  share(member: Member, copy: ListCopy): void {
    const ids = new Map(copy.tasks.map((task) => [task.id, this.id("s")]))
    const project = { ...copy.project, id: SHARED, spaceId: "space" }
    const known = copy.tasks.filter(({ source, deletedAt }) => source || !deletedAt)
    const tasks = known.map((task) => {
      const id = ids.get(task.id) ?? ""
      this.uids.set(id, this.uids.get(task.id) ?? "")
      const parentId = task.parentId && (ids.get(task.parentId) ?? null)
      // As the application does: what somebody wrote before deleting is not sent, nor what was only theirs.
      const row = task.deletedAt === null ? task : withoutEdits(task)
      return { ...row, id, parentId, projectId: task.projectId && project.id, spaceId: "space" }
    })
    this.shared = { project, tasks }
    member.merged = true
  }

  followIds(plan: MergePlan, mine: ListCopy): void {
    for (const [mineId, sharedId] of plan.ids) {
      const uid = this.uids.get(mineId)
      if (uid && !this.uids.has(sharedId)) this.uids.set(sharedId, uid)
    }
    // A tombstone comes back to life when another branch of a simultaneous merge restored the task.
    for (const row of plan.createDeleted) {
      const origin = mine.tasks.find((task) =>
        row.source
          ? task.source?.id === row.source.id
          : task.source === null && task.title === row.title && task.createdAt === row.createdAt,
      )
      const uid = origin && this.uids.get(origin.id)
      if (uid && !this.uids.has(row.id)) this.uids.set(row.id, uid)
    }
    const created = new Set(plan.create.map((row) => row.id))
    const parents = new Set(mine.tasks.map((task) => task.id))
    if (plan.ids.size > parents.size) this.failures.push({ kind: "ids", detail: "trop d'identifiants" })
    for (const id of created) if (!this.uids.has(id)) this.failures.push({ kind: "ids", detail: `${id} sans origine` })
  }

  mergeInto(shared: ListCopy, mine: ListCopy): ListCopy {
    const plan = mergeListCopies(shared, mine)
    this.followIds(plan, mine)
    const merged = applyMergePlan(shared, plan)
    const again = mergeListCopies(merged, mine)
    const changes = again.create.length + again.createDeleted.length + again.patch.length + again.delete.length
    if (changes > 0 || again.project) {
      this.failures.push({ kind: "fusion répétée", detail: JSON.stringify([again.project, again.patch.slice(0, 3)]) })
    }
    return merged
  }

  merge(members: readonly Member[]): void {
    const ready = members.flatMap(({ copy }) => (copy ? [copy] : []))
    for (const copy of ready) this.copies.push(structuredClone(copy))
    for (const member of members) member.merged = true
    const base = this.shared
    if (!base) return
    const branches = ready.map((copy) => this.mergeInto(base, copy))
    this.shared = branches.reduce((left, right) => syncedCopies(left, right))
    if (branches.length > 1) this.shared = applyMergePlan(this.shared, repairMergedList(this.shared))
    this.expectNoRepair(this.shared)
  }

  /** Every device repairs after a synchronization: a list in order must stay as it is, or they would never stop. */
  expectNoRepair(list: ListCopy): void {
    const { project, create, createDeleted, patch, delete: gone } = repairMergedList(list)
    const changes = [...(project ? [project] : []), ...create, ...createDeleted, ...patch, ...gone]
    if (changes.length > 0) this.failures.push({ kind: "réparation", detail: JSON.stringify(changes.slice(0, 3)) })
  }

  mergeSome(): void {
    const ready = this.members.filter((member) => member.copy && !member.merged)
    const [first, ...others] = this.random.shuffled(ready)
    if (!first?.copy) return
    this.tick()
    if (this.shared === null) {
      this.copies.push(structuredClone(first.copy))
      this.share(first, first.copy)
    } else this.merge(this.situation.simultaneous ? [first, ...others.slice(0, 2)] : [first])
  }

  live(): void {
    const events = this.situation.events ?? 30
    const edits = this.situation.edits ?? 0.35
    for (let index = 0; index < 4; index += 1) this.addItems()
    for (let index = 0; index < events; index += 1) {
      const unread = this.members.filter((member) => member.copy === null)
      const working = this.members.filter((member) => member.copy && !member.merged)
      if (unread.length > 0 && this.random.chance(0.15)) this.read(this.random.pick(unread))
      else if (working.length > 0 && this.random.chance(edits)) {
        const { copy } = this.random.pick(working)
        if (copy) this.workHere(copy)
      } else if (this.shared && this.random.chance(edits / 2)) {
        this.editedAfterSharing = true
        this.workHere(this.shared)
        this.expectNoRepair(applyMergePlan(this.shared, repairMergedList(this.shared)))
      } else if (working.length > (this.situation.simultaneous ? 1 : 0) && this.random.chance(0.15)) this.mergeSome()
      else this.liveInTodo()
    }
    for (const member of this.members) if (member.copy === null) this.read(member)
    while (this.members.some((member) => !member.merged)) this.mergeSome()
  }

  // --- The right answer ---------------------------------------------------------------------------------------

  /** What was done to a task, but by those who deleted it afterwards. */
  workOn({ bornHere, edits, leftBy }: History) {
    const isKept = ({ by }: { by: string }) => !leftBy.has(by)
    return { bornHere: bornHere && isKept(bornHere) ? bornHere : null, edits: edits.filter(isKept) }
  }

  valuesOf(history: History): Values {
    const latest = [...history.readings].sort((a, b) => b.at - a.at)[0]
    const values: Values = { ...(history.bornHere?.values ?? latest?.values ?? blankValues()) }
    const edits = this.workOn(history).edits.sort((a, b) => a.at - b.at)
    for (const { field, value } of edits) Object.assign(values, { [field]: value })
    return values
  }

  isDeletedHere({ deletions, restorations, readings }: History): boolean {
    const at = Math.max(0, ...deletions)
    if (at === 0 || restorations.some((restoration) => restoration > at)) return false
    return !readings.some((reading) => reading.changedAt > at)
  }

  expected(parent: string | null, readAt: number): string[] {
    return [...this.histories.values()]
      .filter((history) => history.parent === parent)
      .flatMap((history) => {
        if (this.isDeletedHere(history)) return []
        if (history.readings.length === 0 && !this.workOn(history).bornHere) return []
        const seenAt = Math.max(0, ...history.readings.map((reading) => reading.at))
        const steps = this.expected(history.uid, seenAt)
        const isTouched = this.isTouched(history) || this.hasWorkedSteps(history.uid)
        if (!isTouched && seenAt < readAt) return []
        const values = this.valuesOf(history)
        return [written(this.situation.reread ? { ...values, position: 0 } : values, steps)]
      })
  }

  isTouched(history: History): boolean {
    const { bornHere, edits } = this.workOn(history)
    return bornHere !== null || edits.length > 0
  }

  hasWorkedSteps(uid: string): boolean {
    return [...this.histories.values()].some(
      (step) => step.parent === uid && this.isTouched(step) && !this.isDeletedHere(step),
    )
  }

  rightAnswer(): string[] {
    const fullReads = this.listReads.filter(({ full }) => full).map(({ at }) => at)
    return this.expected(null, Math.max(0, ...fullReads)).sort()
  }

  rightName(): string {
    const latest = (names: readonly { at: number; name: string }[]) => [...names].sort((a, b) => b.at - a.at)[0]?.name
    return latest(this.nameEdits) ?? latest(this.listReads) ?? ""
  }

  /** Graph does not date the changes of a step: was it renamed before or after someone deleted it here? */
  hasUndatedChange(): boolean {
    return [...this.histories.values()].some(({ parent, deletions, readings }) => {
      const at = Math.max(0, ...deletions)
      if (parent === null || at === 0) return false
      const first = Math.min(...readings.map((reading) => reading.changedAt))
      const task = this.histories.get(parent)?.readings ?? []
      // Its task dates it, unless something else changed there since.
      const isDated = (readAt: number) => task.some((reading) => reading.at === readAt && reading.changedAt <= at)
      return readings.some(
        (reading) => reading.at > at && reading.changedAt <= at && reading.changedAt > first && !isDated(reading.at),
      )
    })
  }

  /** A step changed after someone deleted it here, then changed back or only moved: To Do shows nothing of it. */
  hasInvisibleChange(): boolean {
    return [...this.histories.values()].some(({ parent, deletions, readings }) => {
      const at = Math.max(0, ...deletions)
      if (parent === null || at === 0) return false
      const shown = ({ values }: (typeof readings)[number]) => JSON.stringify({ ...values, position: 0 })
      const before = readings.filter((reading) => reading.at <= at).map(shown)
      return readings.some((reading) => reading.changedAt > at && before.includes(shown(reading)))
    })
  }

  check(what: string, copy: ListCopy): void {
    const isUndecidable = this.hasUndatedChange() || this.hasInvisibleChange()
    const kind = isUndecidable ? `indécidable, ${what}` : what
    // An import never reads again the place of a task that it already knows.
    const placed = ({ tasks }: ListCopy) => tasks.map((task) => ({ ...task, position: 0 }))
    const right = this.rightAnswer()
    const found = answerOf(this.situation.reread ? { ...copy, tasks: placed(copy) } : copy)
    const missing = without(right, found)
    const extra = without(found, right)
    if (missing.length + extra.length > 0) {
      const loss = extra.length > missing.length ? "en trop" : extra.length < missing.length ? "perdue" : "différente"
      this.failures.push({
        kind: `${kind} : ${loss}`,
        detail: `attendu ${missing.join(" | ")}\n  trouvé ${extra.join(" | ")}`,
      })
    }
    if (copy.project.name !== this.rightName()) this.failures.push({ kind: `${kind} : nom`, detail: copy.project.name })
  }

  tryOtherOrders(): void {
    if (this.editedAfterSharing) return
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const [first, ...others] = this.random.shuffled(this.copies)
      if (!first) return
      const [saved, member] = [this.shared, { name: "x", copy: null, merged: false }]
      this.share(member, structuredClone(first))
      const start = this.shared as ListCopy | null
      if (start)
        this.check(
          "autre ordre",
          others.reduce((shared, copy) => this.mergeInto(shared, copy), start),
        )
      this.shared = saved
    }
  }
}

function blankValues(): Values {
  return {
    title: "",
    description: "",
    due: null,
    dueTime: null,
    recurrence: null,
    priority: 4,
    completedAt: null,
    labels: [],
    links: [],
    position: 0,
  }
}

export function blankTask(id: string, createdAt: string): CopiedTask {
  return {
    id,
    ...blankValues(),
    dueTimeZone: null,
    reminderAt: null,
    place: null,
    projectId: null,
    sectionId: null,
    parentId: null,
    focusDate: null,
    assigneeId: null,
    spaceId: null,
    source: null,
    createdAt,
    updatedAt: createdAt,
    deletedAt: null,
    clocks: {},
  }
}

export function blankProject(id: string, name: string, source: ImportSource | null, createdAt: string) {
  const project: ListCopy["project"] = {
    id,
    name,
    color: "gray",
    parentId: null,
    position: 0,
    archivedAt: null,
    spaceId: null,
    source,
    createdAt,
    updatedAt: createdAt,
    clocks: {},
  }
  return project
}

function written(values: Values, steps: readonly string[]): string {
  const { title, description, due, dueTime, recurrence, priority, completedAt, labels, links, position } = values
  const parts = [title, description, due, dueTime, recurrence, priority, completedAt, labels, links, position]
  return JSON.stringify([...parts, [...steps].sort()])
}

export function answerOf({ tasks }: ListCopy, parentId: string | null = null): string[] {
  return tasks
    .filter((task) => task.parentId === parentId && task.deletedAt === null)
    .map((task) => written(task, answerOf({ tasks } as ListCopy, task.id)))
    .sort()
}

function without(items: readonly string[], others: readonly string[]): string[] {
  const left = [...others]
  return items.filter((item) => {
    const index = left.indexOf(item)
    if (index >= 0) left.splice(index, 1)
    return index < 0
  })
}

const BOOKKEEPING = new Set(["id", "createdAt", "updatedAt", "clocks", "spaceId"])

type SyncedRow = { id: string; createdAt: string; clocks?: FieldClocks }

/** What the synchronization does: the newest clock wins, field by field. */
function syncedRow<Row extends SyncedRow>(left: Row, right: Row): Row {
  const clockIn = (row: Row, field: string) => Date.parse(row.clocks?.[field] ?? row.clocks?.["*"] ?? row.createdAt)
  const row: Row = { ...left, clocks: { ...left.clocks } }
  for (const field of Object.keys(right).filter((name) => !BOOKKEEPING.has(name))) {
    const name = field as keyof Row
    const order = clockIn(right, field) - clockIn(left, field)
    const wins = order > 0 || (order === 0 && JSON.stringify(right[name]) > JSON.stringify(left[name]))
    if (!wins) continue
    row[name] = right[name]
    const clock = right.clocks?.[field]
    if (clock) row.clocks = { ...row.clocks, [field]: clock }
  }
  return row
}

export function syncedCopies(left: ListCopy, right: ListCopy): ListCopy {
  const others = new Map(right.tasks.map((task) => [task.id, task]))
  const tasks = left.tasks.map((task) => {
    const other = others.get(task.id)
    others.delete(task.id)
    return other ? syncedRow(task, other) : task
  })
  return { project: syncedRow(left.project, right.project), tasks: [...tasks, ...others.values()] }
}

export function runFamily(seed: number, situation: Situation): Failure[] {
  const family = new Family(seed, situation)
  family.live()
  if (family.shared) family.check("fusion", family.shared)
  if (!situation.simultaneous) family.tryOtherOrders()
  return family.failures
}
