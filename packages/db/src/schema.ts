import type {
  FieldClocks,
  ImportSource,
  IsoDate,
  Place,
  Priority,
  ProjectColor,
  Recurrence,
  TaskLink,
} from "@tickleaf/core"
import { index, integer, primaryKey, real, sqliteTable, text } from "drizzle-orm/sqlite-core"

// spaceId names the shared space whose log carries the row; null means the personal log.
// clocks holds, per field, the updatedAt of its last change, so that two people can edit one row at once.
const spaceId = () => text("space_id")
const clocks = () => text("clocks", { mode: "json" }).$type<FieldClocks>().notNull().default({})

export const projects = sqliteTable(
  "projects",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    color: text("color").$type<ProjectColor>().notNull().default("gray"),
    parentId: text("parent_id"),
    position: integer("position").notNull().default(0),
    archivedAt: text("archived_at"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
    deletedAt: text("deleted_at"),
    syncVersion: integer("sync_version"),
    spaceId: spaceId(),
    source: text("source", { mode: "json" }).$type<ImportSource>(),
    clocks: clocks(),
  },
  (table) => [index("projects_parent_id_idx").on(table.parentId)],
)

export const sections = sqliteTable(
  "sections",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id),
    name: text("name").notNull(),
    position: integer("position").notNull().default(0),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
    deletedAt: text("deleted_at"),
    syncVersion: integer("sync_version"),
    spaceId: spaceId(),
    clocks: clocks(),
  },
  (table) => [index("sections_project_id_idx").on(table.projectId)],
)

export const tasks = sqliteTable(
  "tasks",
  {
    id: text("id").primaryKey(),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    due: text("due").$type<IsoDate>(),
    dueTime: text("due_time"),
    dueTimeZone: text("due_time_zone"),
    reminderAt: text("reminder_at"),
    recurrence: text("recurrence", { mode: "json" }).$type<Recurrence>(),
    place: text("place", { mode: "json" }).$type<Place>(),
    priority: integer("priority").$type<Priority>().notNull().default(4),
    projectId: text("project_id").references(() => projects.id),
    sectionId: text("section_id").references(() => sections.id),
    parentId: text("parent_id"),
    position: integer("position").notNull().default(0),
    completedAt: text("completed_at"),
    focusDate: text("focus_date").$type<IsoDate>(),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
    deletedAt: text("deleted_at"),
    syncVersion: integer("sync_version"),
    spaceId: spaceId(),
    labels: text("labels", { mode: "json" }).$type<string[]>().notNull().default([]),
    links: text("links", { mode: "json" }).$type<TaskLink[]>().notNull().default([]),
    assigneeId: text("assignee_id"),
    createdBy: text("created_by"),
    completedBy: text("completed_by"),
    source: text("source", { mode: "json" }).$type<ImportSource>(),
    clocks: clocks(),
  },
  (table) => [
    index("tasks_project_id_idx").on(table.projectId),
    index("tasks_section_id_idx").on(table.sectionId),
    index("tasks_parent_id_idx").on(table.parentId),
    index("tasks_due_idx").on(table.due),
    index("tasks_completed_at_idx").on(table.completedAt),
    index("tasks_focus_date_idx").on(table.focusDate),
  ],
)

export const favoritePlaces = sqliteTable("favorite_places", {
  id: text("id").primaryKey(),
  label: text("label").notNull(),
  latitude: real("latitude").notNull(),
  longitude: real("longitude").notNull(),
  radius: integer("radius").notNull(),
  position: integer("position").notNull().default(0),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  deletedAt: text("deleted_at"),
  syncVersion: integer("sync_version"),
  clocks: clocks(),
})

export const attachments = sqliteTable(
  "attachments",
  {
    id: text("id").primaryKey(),
    taskId: text("task_id").notNull(),
    name: text("name").notNull(),
    contentType: text("content_type").notNull(),
    size: integer("size").notNull(),
    sha256: text("sha256").notNull(),
    position: integer("position").notNull().default(0),
    // The row that carries this file in a shared list. Only on personal rows, for my other devices to send it there.
    movedTo: text("moved_to"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
    deletedAt: text("deleted_at"),
    syncVersion: integer("sync_version"),
    spaceId: spaceId(),
    clocks: clocks(),
  },
  (table) => [index("attachments_task_id_idx").on(table.taskId)],
)

// Synced through the personal log only: it carries the key of each space to the other devices of its owner.
export const spaces = sqliteTable("spaces", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  key: text("key").notNull(),
  serverUrl: text("server_url").notNull(),
  memberId: text("member_id").notNull(),
  // A change of key left me out: whether I said, on any of my devices, what to do with what was kept aside.
  leftOut: text("left_out").$type<"unanswered" | "kept" | "erased">(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  deletedAt: text("deleted_at"),
  syncVersion: integer("sync_version"),
  clocks: clocks(),
})

export const members = sqliteTable(
  "members",
  {
    id: text("id").primaryKey(),
    spaceId: text("space_id").notNull(),
    name: text("name").notNull(),
    color: text("color").$type<ProjectColor>().notNull().default("gray"),
    publicKey: text("public_key").notNull(),
    // The id of the space when they left it on their own, still knowing its key.
    leftFrom: text("left_from"),
    // What the relay was told when they took the key of an invitation. Someone it knows and nobody shows has the key.
    joinedWith: text("joined_with"),
    // What only I can write: that I left on my own, and was not left out.
    farewell: text("farewell"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
    deletedAt: text("deleted_at"),
    syncVersion: integer("sync_version"),
    clocks: clocks(),
  },
  (table) => [index("members_space_id_idx").on(table.spaceId)],
)

// What one person keeps to themselves on a shared task. Its id is the task id; it only travels in the personal log.
export const taskOverlays = sqliteTable("task_overlays", {
  id: text("id").primaryKey(),
  reminderAt: text("reminder_at"),
  focusDate: text("focus_date").$type<IsoDate>(),
  place: text("place", { mode: "json" }).$type<Place>(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  deletedAt: text("deleted_at"),
  syncVersion: integer("sync_version"),
  clocks: clocks(),
})

// Contents that a space may have from this device: they were added to it here, or came from it. Anyone in a space can
// write a row that names a file of mine by its fingerprint, and must not receive it for that. Never synchronized.
export const fileGrants = sqliteTable(
  "file_grants",
  { spaceId: text("space_id").notNull(), sha256: text("sha256").notNull() },
  (table) => [primaryKey({ columns: [table.spaceId, table.sha256] })],
)

// Where a row was copied from, when its content still has to be received from there. Never synchronized.
export const fileOrigins = sqliteTable("file_origins", {
  id: text("id").primaryKey(),
  sha256: text("sha256").notNull(),
  fromId: text("from_id").notNull(),
  fromSpaceId: text("from_space_id"),
})

export type LeftSpaceContent = {
  projects: (typeof projects.$inferSelect)[]
  sections: (typeof sections.$inferSelect)[]
  tasks: (typeof tasks.$inferSelect)[]
  attachments: (typeof attachments.$inferSelect)[]
}

// What this device held of a space that I am no longer part of, until I say what to do with it. Never synchronized.
export const leftSpaces = sqliteTable("left_spaces", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  content: text("content", { mode: "json" }).$type<LeftSpaceContent>().notNull(),
  // Some of it was never sent: my other devices know nothing of it.
  hasUnsent: integer("has_unsent", { mode: "boolean" }).notNull().default(false),
  // Gives the ids of a copy, the same on all my devices and unknown to the others.
  copySeed: text("copy_seed"),
  createdAt: text("created_at").notNull(),
})

// What this device moved from my own lists to a shared one, until the log of the group has it all. The deletion of the
// original waits that long: my other devices would lose sight of it. Never synchronized.
export const heldMoves = sqliteTable("held_moves", {
  /** The original, in my own log. */
  id: text("id").primaryKey(),
  kind: text("kind").$type<"projects" | "sections" | "tasks" | "attachments">().notNull(),
  copyId: text("copy_id").notNull(),
  /** What moved together is released together. */
  moveId: text("move_id").notNull(),
  isAccepted: integer("is_accepted", { mode: "boolean" }).notNull().default(false),
  /** Clocks of `deletedAt` before the move, if it had one, and since. Another deletion is not held. */
  previousClock: text("previous_clock"),
  deletionClock: text("deletion_clock").notNull(),
})

export const syncState = sqliteTable("sync_state", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
})

export type HeldMoveRow = typeof heldMoves.$inferSelect
export type ProjectRow = typeof projects.$inferSelect
export type NewProjectRow = typeof projects.$inferInsert
export type SectionRow = typeof sections.$inferSelect
export type TaskRow = typeof tasks.$inferSelect
export type NewTaskRow = typeof tasks.$inferInsert
export type FavoritePlaceRow = typeof favoritePlaces.$inferSelect
export type AttachmentRow = typeof attachments.$inferSelect
export type SpaceRow = typeof spaces.$inferSelect
export type MemberRow = typeof members.$inferSelect
export type TaskOverlayRow = typeof taskOverlays.$inferSelect
