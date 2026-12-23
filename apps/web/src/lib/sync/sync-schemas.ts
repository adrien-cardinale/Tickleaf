import {
  DEFAULT_CLOCK,
  DEFAULT_PROJECT_COLOR,
  MAX_RECURRENCE_INTERVAL,
  NEVER,
  PRIORITIES,
  PROJECT_COLORS,
  RECURRENCE_UNITS,
} from "@tickleaf/core"
import { z } from "zod"

export const PAYLOAD_VERSION = 12
/** Oldest version able to read what we write. Raise it only when older apps would misread the payload. */
export const OLDEST_READER_VERSION = 12
/** First version whose rows carry a clock per field. */
export const CLOCKS_VERSION = 12

const timestamp = z.iso.datetime()

const dueTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)

const syncFields = {
  id: z.string().min(1),
  createdAt: timestamp,
  updatedAt: timestamp,
  deletedAt: timestamp.nullable(),
  clocks: z.record(z.string(), timestamp).default({}),
}

const weekday = z.literal([0, 1, 2, 3, 4, 5, 6])

const settledSchema = z.object({
  clock: timestamp,
  editedAt: timestamp.optional(),
  withheld: z.boolean().optional(),
  revived: z.boolean().optional(),
})

// Loose objects keep the keys added by newer versions: sending the value back must not erase them.
const importSourceSchema = z.looseObject({
  provider: z.literal("microsoft-todo"),
  id: z.string(),
  importedAt: timestamp,
  createdAt: timestamp.optional(),
  updatedAt: timestamp.optional(),
  shared: z.boolean().optional(),
  owned: z.boolean().optional(),
  fullReadAt: timestamp.nullable().optional(),
  mergedSince: timestamp.optional(),
  settled: z.record(z.string(), settledSchema).optional(),
  extra: z.record(z.string(), z.string()).optional(),
})

const taskLinkSchema = z.looseObject({ url: z.string(), title: z.string(), app: z.string() })

const recurrenceSchema = z.looseObject({
  unit: z.enum(RECURRENCE_UNITS),
  interval: z.number().int().min(1).max(MAX_RECURRENCE_INTERVAL),
  anchorDay: z.number().int().min(1).max(31).optional(),
  weekdays: z.array(weekday).min(1).optional(),
  weekStart: weekday.optional(),
  nth: z.object({ index: z.literal([1, 2, 3, 4, -1]), weekdays: z.array(weekday).min(1) }).optional(),
  until: z.iso.date().optional(),
  remaining: z.number().int().min(1).optional(),
})

const placeFields = {
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  radius: z.number().positive(),
  label: z.string(),
}

const placeSchema = z.looseObject(placeFields)

export const projectRowSchema = z.object({
  ...syncFields,
  name: z.string(),
  color: z.enum(PROJECT_COLORS).catch(DEFAULT_PROJECT_COLOR),
  parentId: z.string().nullable().default(null),
  position: z.number().int(),
  archivedAt: timestamp.nullable(),
  source: importSourceSchema.nullable().default(null),
})

export const sectionRowSchema = z.object({
  ...syncFields,
  projectId: z.string().min(1),
  name: z.string(),
  position: z.number().int(),
})

export const taskRowSchema = z.object({
  ...syncFields,
  title: z.string(),
  description: z.string(),
  due: z.string().nullable(),
  dueTime: dueTime.nullable().default(null),
  dueTimeZone: z.string().min(1).nullable().default(null),
  reminderAt: timestamp.nullable().default(null),
  recurrence: recurrenceSchema.nullable().default(null),
  place: placeSchema.nullable().default(null),
  priority: z.literal(PRIORITIES),
  projectId: z.string().nullable(),
  sectionId: z.string().nullable().default(null),
  parentId: z.string().nullable().default(null),
  position: z.number().int(),
  completedAt: timestamp.nullable(),
  focusDate: z.iso.date().nullable().default(null),
  labels: z.array(z.string()).default([]),
  links: z.array(taskLinkSchema).default([]),
  assigneeId: z.string().nullable().default(null),
  createdBy: z.string().nullable().default(null),
  completedBy: z.string().nullable().default(null),
  source: importSourceSchema.nullable().default(null),
})

export const favoritePlaceRowSchema = z.object({
  ...syncFields,
  ...placeFields,
  radius: z.number().int().positive(),
  position: z.number().int(),
})

export const attachmentRowSchema = z.object({
  ...syncFields,
  taskId: z.string().min(1),
  name: z.string(),
  contentType: z.string(),
  size: z.number().int().min(0),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  position: z.number().int(),
  movedTo: z.string().nullable().default(null),
})

export const spaceRowSchema = z.object({
  ...syncFields,
  id: z.string().regex(/^[0-9a-f]{32}$/),
  name: z.string(),
  key: z.string().min(1),
  serverUrl: z.string().min(1),
  memberId: z.string().min(1),
  leftOut: z.enum(["unanswered", "kept", "erased"]).nullable().default(null).catch(null),
})

export const memberRowSchema = z.object({
  ...syncFields,
  name: z.string(),
  color: z.enum(PROJECT_COLORS).catch(DEFAULT_PROJECT_COLOR),
  publicKey: z.string().min(1),
  leftFrom: z.string().nullable().default(null),
  joinedWith: z.string().nullable().default(null),
  farewell: z.string().nullable().default(null),
})

export const taskOverlayRowSchema = z.object({
  ...syncFields,
  reminderAt: timestamp.nullable().default(null),
  focusDate: z.iso.date().nullable().default(null),
  place: placeSchema.nullable().default(null),
})

export const ROW_SCHEMAS = {
  projects: projectRowSchema,
  sections: sectionRowSchema,
  tasks: taskRowSchema,
  favoritePlaces: favoritePlaceRowSchema,
  attachments: attachmentRowSchema,
  spaces: spaceRowSchema,
  members: memberRowSchema,
  taskOverlays: taskOverlayRowSchema,
} as const

type RawRow = Record<string, unknown>

export function isRecord(value: unknown): value is RawRow {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function withoutUnknownColor(row: RawRow): RawRow {
  if (!("color" in row) || PROJECT_COLORS.some((color) => color === row.color)) return row
  const { color: _, ...rest } = row
  return rest
}

function clocksOf(row: RawRow): RawRow {
  if (isRecord(row.clocks)) return row.clocks
  return typeof row.updatedAt === "string" ? { [DEFAULT_CLOCK]: row.updatedAt } : {}
}

// A field missing from a row carries no opinion: its default value must not win over anyone's.
function withClocksCompleted(fields: readonly string[]) {
  return (raw: unknown) => {
    if (!isRecord(raw)) return raw
    const row = withoutUnknownColor(raw)
    const missing = fields.filter((field) => !Object.hasOwn(row, field)).map((field) => [field, NEVER])
    return { ...row, clocks: { ...clocksOf(row), ...Object.fromEntries(missing) } }
  }
}

const ROW_IDENTITY = new Set(["id", "createdAt", "updatedAt", "clocks"])

function rowsOf<Schema extends z.ZodObject>(schema: Schema) {
  const fields = Object.keys(schema.shape).filter((field) => !ROW_IDENTITY.has(field))
  return z.array(z.preprocess(withClocksCompleted(fields), schema)).default([])
}

export const payloadHeaderSchema = z.object({
  v: z.number().int(),
  compatibleFrom: z.number().int().optional(),
})

export const payloadSchema = z.object({
  v: z.number().int().min(1).max(PAYLOAD_VERSION),
  projects: rowsOf(projectRowSchema),
  sections: rowsOf(sectionRowSchema),
  tasks: rowsOf(taskRowSchema),
  favoritePlaces: rowsOf(favoritePlaceRowSchema),
  attachments: rowsOf(attachmentRowSchema),
  spaces: rowsOf(spaceRowSchema),
  members: rowsOf(memberRowSchema),
  taskOverlays: rowsOf(taskOverlayRowSchema),
})

export type ProjectRowPayload = z.infer<typeof projectRowSchema>
export type SectionRowPayload = z.infer<typeof sectionRowSchema>
export type TaskRowPayload = z.infer<typeof taskRowSchema>
export type FavoritePlaceRowPayload = z.infer<typeof favoritePlaceRowSchema>
export type AttachmentRowPayload = z.infer<typeof attachmentRowSchema>
export type SpaceRowPayload = z.infer<typeof spaceRowSchema>
export type MemberRowPayload = z.infer<typeof memberRowSchema>
export type TaskOverlayRowPayload = z.infer<typeof taskOverlayRowSchema>
export type SyncPayload = z.infer<typeof payloadSchema>
