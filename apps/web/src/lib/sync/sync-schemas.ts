import {
  DEFAULT_PROJECT_COLOR,
  MAX_RECURRENCE_INTERVAL,
  PRIORITIES,
  PROJECT_COLORS,
  RECURRENCE_UNITS,
} from "@tickleaf/core"
import { z } from "zod"

export const PAYLOAD_VERSION = 12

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

const importSourceSchema = z.object({
  provider: z.literal("microsoft-todo"),
  id: z.string(),
  importedAt: timestamp,
  createdAt: timestamp.optional(),
  updatedAt: timestamp.optional(),
  shared: z.boolean().optional(),
  owned: z.boolean().optional(),
  extra: z.record(z.string(), z.string()).optional(),
})

const taskLinkSchema = z.object({ url: z.string(), title: z.string(), app: z.string() })

const recurrenceSchema = z.object({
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

const placeSchema = z.object(placeFields)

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
})

export const spaceRowSchema = z.object({
  ...syncFields,
  id: z.string().regex(/^[0-9a-f]{32}$/),
  name: z.string(),
  key: z.string().min(1),
  serverUrl: z.string().min(1),
  memberId: z.string().min(1),
})

export const memberRowSchema = z.object({
  ...syncFields,
  name: z.string(),
  color: z.enum(PROJECT_COLORS).catch(DEFAULT_PROJECT_COLOR),
  publicKey: z.string().min(1),
})

export const taskOverlayRowSchema = z.object({
  ...syncFields,
  reminderAt: timestamp.nullable().default(null),
  focusDate: z.iso.date().nullable().default(null),
  place: placeSchema.nullable().default(null),
})

export const payloadHeaderSchema = z.object({ v: z.number().int() })

export const payloadSchema = z.object({
  v: z.number().int().min(1).max(PAYLOAD_VERSION),
  projects: z.array(projectRowSchema).default([]),
  sections: z.array(sectionRowSchema).default([]),
  tasks: z.array(taskRowSchema).default([]),
  favoritePlaces: z.array(favoritePlaceRowSchema).default([]),
  attachments: z.array(attachmentRowSchema).default([]),
  spaces: z.array(spaceRowSchema).default([]),
  members: z.array(memberRowSchema).default([]),
  taskOverlays: z.array(taskOverlayRowSchema).default([]),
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
