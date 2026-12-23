import type { Place } from "./places"
import type { ProjectColor } from "./projects"
import type { Recurrence } from "./recurrence"

/** The languages the interface can be offered in; fr and en are the sources, the others are translations. */
export const LANGUAGES = [
  "fr",
  "en",
  "ar",
  "bg",
  "ca",
  "cs",
  "da",
  "de",
  "el",
  "es",
  "fa",
  "fi",
  "he",
  "hi",
  "hr",
  "hu",
  "id",
  "it",
  "ja",
  "ko",
  "lt",
  "lv",
  "ms",
  "nb",
  "nl",
  "pl",
  "pt-BR",
  "pt-PT",
  "ro",
  "ru",
  "sk",
  "sl",
  "sv",
  "th",
  "tr",
  "uk",
  "ur",
  "vi",
  "zh-Hans",
  "zh-Hant",
] as const

export type Language = (typeof LANGUAGES)[number]

export const PRIORITIES = [1, 2, 3, 4] as const

export type Priority = (typeof PRIORITIES)[number]

export const DEFAULT_PRIORITY: Priority = 4

export type IsoDate = string

export type DueTime = string

export type FieldClocks = Record<string, string>

/**
 * While the field keeps this clock, it was edited in Tickleaf at editedAt, or else read from the source. Withheld: the
 * value was private and left out, so that any other one is better. Revived, for a deletion: the task came back because
 * the source had changed it, so that only its own readings tell until when the source had it.
 */
export type SettledValue = { clock: string; editedAt?: string; withheld?: boolean; revived?: boolean }

/** Where an imported row comes from: re-importing updates it, and copies brought by relatives are recognised. */
export type ImportSource = {
  provider: "microsoft-todo"
  /** Identifier in the source account. */
  id: string
  /** When the copy was read from the source. */
  importedAt: string
  createdAt?: string
  updatedAt?: string
  /** Lists only. */
  shared?: boolean
  owned?: boolean
  /**
   * When everything inside was last read: the tasks of a list, the steps of a task. Absent: at importedAt.
   * Null: never in full, so that something missing from this copy proves nothing.
   */
  fullReadAt?: string | null
  /**
   * Set once several copies were merged into the row: when the first of them was read. From then on, a clock less than
   * a minute after it marks a value read from the source, and a later one an edit made in Tickleaf.
   */
  mergedSince?: string
  /** Merged rows: what the clock of a field does not tell by itself. */
  settled?: Record<string, SettledValue>
  /** Source fields that Tickleaf does not show, kept so that nothing is lost. */
  extra?: Record<string, string>
}

export type TaskLink = { url: string; title: string; app: string }

export type Attachment = {
  id: string
  taskId: string
  name: string
  contentType: string
  size: number
  sha256: string
  position: number
  spaceId: string | null
  createdAt: string
  updatedAt: string
}

export type Space = {
  id: string
  name: string
  key: string
  serverUrl: string
  memberId: string
  createdAt: string
  updatedAt: string
}

export type Member = {
  id: string
  spaceId: string
  name: string
  color: ProjectColor
  publicKey: string
  createdAt: string
  updatedAt: string
}

export type Project = {
  id: string
  name: string
  color: ProjectColor
  parentId: string | null
  position: number
  archivedAt: string | null
  spaceId: string | null
  source: ImportSource | null
  createdAt: string
  updatedAt: string
}

export type Section = {
  id: string
  projectId: string
  name: string
  position: number
  spaceId: string | null
  createdAt: string
  updatedAt: string
}

export type Task = {
  id: string
  title: string
  description: string
  due: IsoDate | null
  dueTime: DueTime | null
  dueTimeZone: string | null
  reminderAt: string | null
  recurrence: Recurrence | null
  place: Place | null
  priority: Priority
  projectId: string | null
  sectionId: string | null
  parentId: string | null
  position: number
  completedAt: string | null
  focusDate: IsoDate | null
  labels: string[]
  links: TaskLink[]
  assigneeId: string | null
  /** On a shared task: the members who added it and who finished it, when they are known. */
  createdBy?: string | null
  completedBy?: string | null
  spaceId: string | null
  source: ImportSource | null
  createdAt: string
  updatedAt: string
}

export function isPriority(value: unknown): value is Priority {
  return typeof value === "number" && (PRIORITIES as readonly number[]).includes(value)
}

export function isLanguage(value: unknown): value is Language {
  return typeof value === "string" && (LANGUAGES as readonly string[]).includes(value)
}
