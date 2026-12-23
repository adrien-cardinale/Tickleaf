import type { GraphDateTime, GraphRecurrence } from "../graph-types"
import { encodeBase64, type FakeAccount, type FakeList, type FakeTask } from "./server"

export type SampleLanguage = "fr" | "en"

export type FamilyOptions = {
  language: SampleLanguage
  /** The day that the due dates are written around. */
  today: Date
  /** Nobody knows whether two members see the same identifiers for a shared list, so both can be tried. */
  sameIds: boolean
}

export const FAMILY = ["anna", "ben", "chloe"] as const

export type FamilyMember = (typeof FAMILY)[number]

const DAY_MS = 86_400_000
/** Smallest valid PNG: one green pixel. */
const PIXEL = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkaPhfDwAEAwGAWjR9awAAAABJRU5ErkJggg=="

type SampleTask = {
  key: string
  title: [fr: string, en: string]
  note?: [fr: string, en: string]
  html?: boolean
  dueIn?: number
  reminderIn?: number
  repeat?: GraphRecurrence["pattern"]
  steps?: [fr: string, en: string][]
  categories?: [fr: string, en: string][]
  important?: boolean
  done?: boolean
  link?: string
  photo?: [fr: string, en: string]
}

type SampleList = { key: string; name: [fr: string, en: string]; kind?: "default" | "flagged"; tasks: SampleTask[] }

const SHARED_LISTS: readonly SampleList[] = [
  {
    key: "groceries",
    name: ["🛒 Courses", "🛒 Groceries"],
    tasks: [
      { key: "milk", title: ["Lait", "Milk"] },
      { key: "bread", title: ["Pain", "Bread"], done: true },
      {
        key: "cake",
        title: ["Gâteau d’anniversaire", "Birthday cake"],
        dueIn: 3,
        important: true,
        steps: [
          ["Œufs", "Eggs"],
          ["Farine", "Flour"],
          ["Bougies", "Candles"],
        ],
        photo: ["recette.png", "recipe.png"],
      },
      { key: "milk-again", title: ["Lait", "Milk"], note: ["Sans lactose, pour Chloé", "Lactose free, for Chloé"] },
    ],
  },
  {
    key: "house",
    name: ["🏠 Maison", "🏠 House"],
    tasks: [
      {
        key: "bins",
        title: ["Sortir les poubelles", "Take out the bins"],
        dueIn: 1,
        reminderIn: 0.8,
        repeat: { type: "weekly", interval: 1, daysOfWeek: ["monday", "thursday"], firstDayOfWeek: "monday" },
      },
      {
        key: "boiler",
        title: ["Réviser la chaudière", "Service the boiler"],
        note: [
          "<html><body><p>Appeler <b>avant 17 h</b></p><ul><li>Facture 2025</li><li>Code de l’immeuble</li></ul></body></html>",
          "<html><body><p>Call <b>before 5 pm</b></p><ul><li>2025 invoice</li><li>Building code</li></ul></body></html>",
        ],
        html: true,
        dueIn: 20,
        repeat: { type: "absoluteYearly", interval: 1 },
      },
      {
        key: "bank",
        title: ["Vérifier le budget", "Check the budget"],
        dueIn: 9,
        repeat: { type: "relativeMonthly", interval: 1, index: "last", daysOfWeek: ["friday"] },
        categories: [["Argent", "Money"]],
      },
    ],
  },
]

const OWN_LISTS: Readonly<Record<FamilyMember, readonly SampleList[]>> = {
  anna: [
    {
      key: "tasks",
      name: ["Tâches", "Tasks"],
      kind: "default",
      tasks: [
        {
          key: "dentist",
          title: ["Dentiste", "Dentist"],
          dueIn: 2,
          reminderIn: 1.9,
          categories: [["Santé", "Health"]],
        },
        { key: "passport", title: ["Refaire le passeport", "Renew the passport"], dueIn: 45, important: true },
      ],
    },
    {
      key: "flagged",
      name: ["Courriel avec indicateur", "Flagged Emails"],
      kind: "flagged",
      tasks: [
        {
          key: "school",
          title: ["Réunion de l’école", "School meeting"],
          link: "https://outlook.live.com/mail/0/deeplink/read/sample",
        },
      ],
    },
  ],
  ben: [
    {
      key: "tasks",
      name: ["Tâches", "Tasks"],
      kind: "default",
      tasks: [{ key: "bike", title: ["Réparer le vélo", "Fix the bike"], dueIn: 5 }],
    },
  ],
  chloe: [
    {
      key: "tasks",
      name: ["Tâches", "Tasks"],
      kind: "default",
      tasks: [{ key: "piano", title: ["Piano", "Piano practice"], dueIn: 0, repeat: { type: "daily", interval: 1 } }],
    },
  ],
}

function idFor(member: string, ...keys: string[]): string {
  return `${btoa(`fake/${member}/${keys.join("/")}`).replace(/=+$/, "")}AAA=`
}

function midnight(today: Date, days: number): GraphDateTime {
  const day = new Date(today.getFullYear(), today.getMonth(), today.getDate() + days)
  return { dateTime: `${day.toISOString().slice(0, 19)}.0000000`, timeZone: "UTC" }
}

function localDate(today: Date, days: number): string {
  const day = new Date(today.getFullYear(), today.getMonth(), today.getDate() + days, 12)
  return day.toISOString().slice(0, 10)
}

function instantIn(today: Date, days: number): GraphDateTime {
  return { dateTime: new Date(today.getTime() + days * DAY_MS).toISOString().replace("Z", "0000"), timeZone: "UTC" }
}

/** circle: who sees the list. A shared task was created once, so every member gets the same creation time. */
type Writer = { owner: string; circle: string; listKey: string; options: FamilyOptions }

function repeatOf({ repeat, dueIn = 0 }: SampleTask, today: Date): GraphRecurrence | null {
  if (!repeat) return null
  const startDate = localDate(today, dueIn)
  const day = Number(startDate.slice(8, 10))
  const month = Number(startDate.slice(5, 7))
  const pattern = {
    interval: 1,
    month: repeat.type === "absoluteYearly" ? month : 0,
    dayOfMonth: repeat.type?.startsWith("absolute") ? day : 0,
    daysOfWeek: [],
    firstDayOfWeek: "sunday",
    index: "first",
    ...repeat,
  }
  const range = { type: "noEnd", startDate, endDate: "0001-01-01", recurrenceTimeZone: "UTC", numberOfOccurrences: 0 }
  return { pattern, range }
}

/** Up to a day, different from one list to another: no two real tasks are created at the same millisecond. */
function creationDelay(circle: string, listKey: string): number {
  const seed = [...`${circle}/${listKey}`].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) % DAY_MS, 7)
  return DAY_MS - seed
}

function writeTask(sample: SampleTask, position: number, { owner, circle, listKey, options }: Writer): FakeTask {
  const { language, today } = options
  const say = (text: readonly [string, string]) => text[language === "fr" ? 0 : 1]
  const id = idFor(owner, listKey, sample.key)
  const created = new Date(today.getTime() - (30 - position) * DAY_MS - creationDelay(circle, listKey)).toISOString()
  const modified = new Date(today.getTime() - 2 * DAY_MS).toISOString()
  const recurrence = repeatOf(sample, today)
  return {
    id,
    title: say(sample.title),
    status: sample.done ? "completed" : "notStarted",
    importance: sample.important ? "high" : "normal",
    isReminderOn: sample.reminderIn !== undefined,
    createdDateTime: created,
    lastModifiedDateTime: modified,
    bodyLastModifiedDateTime: sample.note ? modified : "0001-01-01T00:00:00Z",
    categories: (sample.categories ?? []).map(say),
    body: { content: sample.note ? say(sample.note) : "", contentType: sample.html ? "html" : "text" },
    ...(sample.dueIn === undefined ? {} : { dueDateTime: midnight(today, sample.dueIn) }),
    ...(sample.reminderIn === undefined ? {} : { reminderDateTime: instantIn(today, sample.reminderIn) }),
    ...(sample.done ? { completedDateTime: instantIn(today, -2) } : {}),
    ...(recurrence === null ? {} : { recurrence }),
    checklistItems: (sample.steps ?? []).map((step, index) => ({
      id: `${id}-step-${index}`,
      displayName: say(step),
      isChecked: index === 0,
      createdDateTime: created,
      ...(index === 0 ? { checkedDateTime: modified } : {}),
    })),
    linkedResources: sample.link
      ? [{ id: `${id}-link`, webUrl: sample.link, applicationName: "Outlook", displayName: say(sample.title) }]
      : [],
    attachments: sample.photo
      ? [
          {
            id: `${id}-file`,
            name: say(sample.photo),
            contentType: "image/png",
            size: atob(PIXEL).length,
            lastModifiedDateTime: modified,
            contentBytes: PIXEL,
          },
        ]
      : [],
  }
}

function writeList(sample: SampleList, member: FamilyMember, isShared: boolean, options: FamilyOptions): FakeList {
  const owner = isShared && options.sameIds ? "family" : member
  const circle = isShared ? "family" : member
  const wellknown = { default: "defaultList", flagged: "flaggedEmails" } as const
  return {
    list: {
      id: idFor(owner, sample.key),
      displayName: sample.name[options.language === "fr" ? 0 : 1],
      isOwner: !isShared || member === "anna",
      isShared,
      wellknownListName: sample.kind ? wellknown[sample.kind] : "none",
    },
    tasks: sample.tasks.map((task, position) =>
      writeTask(task, position, { owner, circle, listKey: sample.key, options }),
    ),
  }
}

/** Three people who share two lists and have some of their own, as their three Microsoft accounts would give them. */
export function createFamily(options: Partial<FamilyOptions> = {}): FakeAccount[] {
  const settings: FamilyOptions = { language: "en", today: new Date(), sameIds: false, ...options }
  return FAMILY.map((member) => ({
    id: member,
    lists: [
      ...OWN_LISTS[member].map((list) => writeList(list, member, false, settings)),
      ...SHARED_LISTS.map((list) => writeList(list, member, true, settings)),
    ],
  }))
}

export type TaskFields = Partial<FakeTask> & { title: string }

/** A task as Microsoft gives a plain one, for tests. */
export function fakeTask(id: string, fields: TaskFields): FakeTask {
  return {
    id,
    status: "notStarted",
    importance: "normal",
    isReminderOn: false,
    createdDateTime: "2026-01-05T08:00:00.1234567Z",
    lastModifiedDateTime: "2026-01-06T09:30:00.7654321Z",
    categories: [],
    body: { content: "", contentType: "text" },
    checklistItems: [],
    linkedResources: [],
    attachments: [],
    ...fields,
  }
}

export function fakeFile(id: string, name: string, text: string, contentType = "text/plain") {
  const bytes = new TextEncoder().encode(text)
  return { id, name, contentType, size: bytes.length, contentBytes: encodeBase64(bytes) }
}
