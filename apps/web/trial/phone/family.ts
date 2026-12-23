import { createFamily, type FakeAccount, type FakeList, type FakeTask, fakeTask } from "@/lib/import/fake-graph"
import type { PhoneName } from "../shared/world"
import { drawRecipe } from "./recipe-picture"

const HOUR_MS = 3_600_000
const MEMBER = { lea: "anna", marc: "ben" } as const

/** Marc copied his lists yesterday. Microsoft To Do went on without him since. */
export const MARC_READ_HOURS_AGO = 26

export const ADDED_BY_MARC = "Croquettes du chat"

function hoursAgo(hours: number): string {
  return new Date(Date.now() - hours * HOUR_MS).toISOString()
}

function changeTask(list: FakeList, title: string, change: Partial<FakeTask>): void {
  const task = list.tasks.find((one) => one.title === title)
  if (!task) throw new Error(`No task « ${title} » in the sample family`)
  Object.assign(task, change)
}

function listNamed({ lists }: FakeAccount, name: string): FakeList {
  const found = lists.find(({ list }) => list.displayName?.includes(name))
  if (!found) throw new Error(`No list « ${name} » in the sample family`)
  return found
}

/** Two tasks of the sample family have the same title. Here, it would look like a copy that was not brought together. */
function tellMilksApart(account: FakeAccount): void {
  const [, second] = listNamed(account, "Courses").tasks.filter(({ title }) => title === "Lait")
  if (second) second.title = "Lait sans lactose"
}

/** What the family did in Microsoft To Do between Marc's copy and Léa's. */
function addLatestChanges(account: FakeAccount): void {
  const groceries = listNamed(account, "Courses")
  const added = { createdDateTime: hoursAgo(5), lastModifiedDateTime: hoursAgo(5) }
  groceries.tasks.push(fakeTask("sample-cheese", { title: "Fromage râpé", ...added }))
  changeTask(listNamed(account, "Maison"), "Vérifier le budget", {
    importance: "high",
    lastModifiedDateTime: hoursAgo(4),
  })
}

/** Léa's own list, with the few things that Tickleaf has no place for, so that the report has something to say. */
function addUnusualTask(account: FakeAccount): void {
  const created = { createdDateTime: hoursAgo(300), lastModifiedDateTime: hoursAgo(90) }
  const start = new Date(Date.now() + 24 * HOUR_MS).toISOString().slice(0, 11)
  const unusual = {
    title: "Trier les photos des vacances",
    importance: "low",
    status: "inProgress",
    startDateTime: { dateTime: `${start}00:00:00.0000000`, timeZone: "UTC" },
  } as const
  listNamed(account, "Tâches").tasks.push(fakeTask("sample-photos", { ...unusual, ...created }))
}

async function addRecipe(account: FakeAccount): Promise<void> {
  const files = listNamed(account, "Courses").tasks.flatMap(({ attachments }) => attachments)
  const picture = await drawRecipe()
  for (const file of files) Object.assign(file, picture)
}

/** The account of one person, as Microsoft gives it. The two copies of a shared list have different identifiers. */
export async function accountOf(phone: PhoneName, today: Date): Promise<FakeAccount> {
  const account = createFamily({ language: "fr", today }).find(({ id }) => id === MEMBER[phone])
  if (!account) throw new Error("No such person in the sample family")
  account.id = phone
  tellMilksApart(account)
  await addRecipe(account)
  if (phone === "lea") {
    addLatestChanges(account)
    addUnusualTask(account)
  }
  return account
}
