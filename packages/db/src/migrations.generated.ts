import type { Migration } from "./migrations"

export const GENERATED_MIGRATIONS: readonly Migration[] = [
  {
    tag: "0000_init",
    when: 1792139094285,
    sql: "CREATE TABLE `projects` (\n\t`id` text PRIMARY KEY NOT NULL,\n\t`name` text NOT NULL,\n\t`position` integer DEFAULT 0 NOT NULL,\n\t`archived_at` text,\n\t`created_at` text NOT NULL,\n\t`updated_at` text NOT NULL\n);\n--> statement-breakpoint\nCREATE TABLE `tasks` (\n\t`id` text PRIMARY KEY NOT NULL,\n\t`title` text NOT NULL,\n\t`description` text DEFAULT '' NOT NULL,\n\t`due` text,\n\t`priority` integer DEFAULT 4 NOT NULL,\n\t`project_id` text,\n\t`position` integer DEFAULT 0 NOT NULL,\n\t`completed_at` text,\n\t`created_at` text NOT NULL,\n\t`updated_at` text NOT NULL,\n\tFOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE no action\n);\n--> statement-breakpoint\nCREATE INDEX `tasks_project_id_idx` ON `tasks` (`project_id`);--> statement-breakpoint\nCREATE INDEX `tasks_due_idx` ON `tasks` (`due`);--> statement-breakpoint\nCREATE INDEX `tasks_completed_at_idx` ON `tasks` (`completed_at`);",
  },
  {
    tag: "0001_sync",
    when: 1792141011395,
    sql: "CREATE TABLE `sync_state` (\n\t`key` text PRIMARY KEY NOT NULL,\n\t`value` text NOT NULL\n);\n--> statement-breakpoint\nALTER TABLE `projects` ADD `deleted_at` text;--> statement-breakpoint\nALTER TABLE `projects` ADD `sync_version` integer;--> statement-breakpoint\nALTER TABLE `tasks` ADD `deleted_at` text;--> statement-breakpoint\nALTER TABLE `tasks` ADD `sync_version` integer;",
  },
  {
    tag: "0002_sections",
    when: 1792241616083,
    sql: "CREATE TABLE `sections` (\n\t`id` text PRIMARY KEY NOT NULL,\n\t`project_id` text NOT NULL,\n\t`name` text NOT NULL,\n\t`position` integer DEFAULT 0 NOT NULL,\n\t`created_at` text NOT NULL,\n\t`updated_at` text NOT NULL,\n\t`deleted_at` text,\n\t`sync_version` integer,\n\tFOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE no action\n);\n--> statement-breakpoint\nCREATE INDEX `sections_project_id_idx` ON `sections` (`project_id`);--> statement-breakpoint\nALTER TABLE `tasks` ADD `section_id` text REFERENCES sections(id);--> statement-breakpoint\nCREATE INDEX `tasks_section_id_idx` ON `tasks` (`section_id`);",
  },
  {
    tag: "0003_reminders",
    when: 1792243076924,
    sql: "ALTER TABLE `tasks` ADD `reminder_at` text;",
  },
  {
    tag: "0004_recurrence",
    when: 1792266814603,
    sql: "ALTER TABLE `tasks` ADD `recurrence` text;",
  },
  {
    tag: "0005_subtasks",
    when: 1792267552656,
    sql: "ALTER TABLE `tasks` ADD `parent_id` text;--> statement-breakpoint\nCREATE INDEX `tasks_parent_id_idx` ON `tasks` (`parent_id`);",
  },
  {
    tag: "0006_subprojects",
    when: 1792270118928,
    sql: "ALTER TABLE `projects` ADD `parent_id` text;--> statement-breakpoint\nCREATE INDEX `projects_parent_id_idx` ON `projects` (`parent_id`);",
  },
  {
    tag: "0007_project-colors",
    when: 1792271356893,
    sql: "ALTER TABLE `projects` ADD `color` text DEFAULT 'gray' NOT NULL;",
  },
  {
    tag: "0008_places",
    when: 1793970647548,
    sql: "ALTER TABLE `tasks` ADD `place` text;",
  },
  {
    tag: "0009_favorite-places",
    when: 1794080838692,
    sql: "CREATE TABLE `favorite_places` (\n\t`id` text PRIMARY KEY NOT NULL,\n\t`label` text NOT NULL,\n\t`latitude` real NOT NULL,\n\t`longitude` real NOT NULL,\n\t`radius` integer NOT NULL,\n\t`position` integer DEFAULT 0 NOT NULL,\n\t`created_at` text NOT NULL,\n\t`updated_at` text NOT NULL,\n\t`deleted_at` text,\n\t`sync_version` integer\n);\n",
  },
  {
    tag: "0010_due-time",
    when: 1794082830031,
    sql: "ALTER TABLE `tasks` ADD `due_time` text;",
  },
  {
    tag: "0011_due-time-zone",
    when: 1794084467773,
    sql: "ALTER TABLE `tasks` ADD `due_time_zone` text;",
  },
  {
    tag: "0012_focus-date",
    when: 1794087967816,
    sql: "ALTER TABLE `tasks` ADD `focus_date` text;--> statement-breakpoint\nCREATE INDEX `tasks_focus_date_idx` ON `tasks` (`focus_date`);",
  },
  {
    tag: "0013_shared-spaces",
    when: 1798019160019,
    sql: "CREATE TABLE `attachments` (\n\t`id` text PRIMARY KEY NOT NULL,\n\t`task_id` text NOT NULL,\n\t`name` text NOT NULL,\n\t`content_type` text NOT NULL,\n\t`size` integer NOT NULL,\n\t`sha256` text NOT NULL,\n\t`position` integer DEFAULT 0 NOT NULL,\n\t`created_at` text NOT NULL,\n\t`updated_at` text NOT NULL,\n\t`deleted_at` text,\n\t`sync_version` integer,\n\t`space_id` text,\n\t`clocks` text DEFAULT '{}' NOT NULL\n);\n--> statement-breakpoint\nCREATE INDEX `attachments_task_id_idx` ON `attachments` (`task_id`);--> statement-breakpoint\nCREATE TABLE `members` (\n\t`id` text PRIMARY KEY NOT NULL,\n\t`space_id` text NOT NULL,\n\t`name` text NOT NULL,\n\t`color` text DEFAULT 'gray' NOT NULL,\n\t`public_key` text NOT NULL,\n\t`created_at` text NOT NULL,\n\t`updated_at` text NOT NULL,\n\t`deleted_at` text,\n\t`sync_version` integer,\n\t`clocks` text DEFAULT '{}' NOT NULL\n);\n--> statement-breakpoint\nCREATE INDEX `members_space_id_idx` ON `members` (`space_id`);--> statement-breakpoint\nCREATE TABLE `spaces` (\n\t`id` text PRIMARY KEY NOT NULL,\n\t`name` text NOT NULL,\n\t`key` text NOT NULL,\n\t`server_url` text NOT NULL,\n\t`member_id` text NOT NULL,\n\t`created_at` text NOT NULL,\n\t`updated_at` text NOT NULL,\n\t`deleted_at` text,\n\t`sync_version` integer,\n\t`clocks` text DEFAULT '{}' NOT NULL\n);\n--> statement-breakpoint\nCREATE TABLE `task_overlays` (\n\t`id` text PRIMARY KEY NOT NULL,\n\t`reminder_at` text,\n\t`focus_date` text,\n\t`place` text,\n\t`created_at` text NOT NULL,\n\t`updated_at` text NOT NULL,\n\t`deleted_at` text,\n\t`sync_version` integer,\n\t`clocks` text DEFAULT '{}' NOT NULL\n);\n--> statement-breakpoint\nALTER TABLE `favorite_places` ADD `clocks` text DEFAULT '{}' NOT NULL;--> statement-breakpoint\nALTER TABLE `projects` ADD `space_id` text;--> statement-breakpoint\nALTER TABLE `projects` ADD `source` text;--> statement-breakpoint\nALTER TABLE `projects` ADD `clocks` text DEFAULT '{}' NOT NULL;--> statement-breakpoint\nALTER TABLE `sections` ADD `space_id` text;--> statement-breakpoint\nALTER TABLE `sections` ADD `clocks` text DEFAULT '{}' NOT NULL;--> statement-breakpoint\nALTER TABLE `tasks` ADD `space_id` text;--> statement-breakpoint\nALTER TABLE `tasks` ADD `labels` text DEFAULT '[]' NOT NULL;--> statement-breakpoint\nALTER TABLE `tasks` ADD `links` text DEFAULT '[]' NOT NULL;--> statement-breakpoint\nALTER TABLE `tasks` ADD `assignee_id` text;--> statement-breakpoint\nALTER TABLE `tasks` ADD `source` text;--> statement-breakpoint\nALTER TABLE `tasks` ADD `clocks` text DEFAULT '{}' NOT NULL;",
  },
  {
    tag: "0014_legacy-clocks",
    when: 1798019817097,
    sql: "-- Rows written before the clocks existed: all their fields date from the last change of the row, and of two changes of the\n-- same instant, the later one in the log counts. The columns that did not exist yet hold nobody's choice.\n-- The same rows read from the log get the same clocks: see withLegacyClock.\nUPDATE `projects` SET `clocks` = json_object('*', strftime('%Y-%m-%dT%H:%M:%f', `updated_at`) || printf('%06dZ', min(coalesce(`sync_version`, 0), 999999)), 'source', '1970-01-01T00:00:00.000Z') WHERE `clocks` = '{}';\n--> statement-breakpoint\nUPDATE `sections` SET `clocks` = json_object('*', strftime('%Y-%m-%dT%H:%M:%f', `updated_at`) || printf('%06dZ', min(coalesce(`sync_version`, 0), 999999))) WHERE `clocks` = '{}';\n--> statement-breakpoint\nUPDATE `tasks` SET `clocks` = json_object('*', strftime('%Y-%m-%dT%H:%M:%f', `updated_at`) || printf('%06dZ', min(coalesce(`sync_version`, 0), 999999)), 'labels', '1970-01-01T00:00:00.000Z', 'links', '1970-01-01T00:00:00.000Z', 'assigneeId', '1970-01-01T00:00:00.000Z', 'createdBy', '1970-01-01T00:00:00.000Z', 'completedBy', '1970-01-01T00:00:00.000Z', 'source', '1970-01-01T00:00:00.000Z') WHERE `clocks` = '{}';\n--> statement-breakpoint\nUPDATE `favorite_places` SET `clocks` = json_object('*', strftime('%Y-%m-%dT%H:%M:%f', `updated_at`) || printf('%06dZ', min(coalesce(`sync_version`, 0), 999999))) WHERE `clocks` = '{}';\n",
  },
  {
    tag: "0015_task-people",
    when: 1798022612257,
    sql: "ALTER TABLE `tasks` ADD `created_by` text;--> statement-breakpoint\nALTER TABLE `tasks` ADD `completed_by` text;",
  },
  {
    tag: "0016_member-departures",
    when: 1798039214799,
    sql: "ALTER TABLE `members` ADD `left_from` text;",
  },
  {
    tag: "0017_joined-with",
    when: 1798039812178,
    sql: "ALTER TABLE `members` ADD `joined_with` text;",
  },
  {
    tag: "0018_file-provenance",
    when: 1798040391921,
    sql: "CREATE TABLE `file_grants` (\n\t`space_id` text NOT NULL,\n\t`sha256` text NOT NULL,\n\tPRIMARY KEY(`space_id`, `sha256`)\n);\n--> statement-breakpoint\nCREATE TABLE `file_origins` (\n\t`id` text PRIMARY KEY NOT NULL,\n\t`sha256` text NOT NULL,\n\t`from_id` text NOT NULL,\n\t`from_space_id` text\n);\n--> statement-breakpoint\nALTER TABLE `attachments` ADD `moved_to` text;--> statement-breakpoint\nINSERT OR IGNORE INTO `file_grants` (`space_id`, `sha256`) SELECT `space_id`, `sha256` FROM `attachments` WHERE `space_id` IS NOT NULL;\n",
  },
  {
    tag: "0019_left-spaces",
    when: 1798040624095,
    sql: "CREATE TABLE `left_spaces` (\n\t`id` text PRIMARY KEY NOT NULL,\n\t`name` text NOT NULL,\n\t`content` text NOT NULL,\n\t`created_at` text NOT NULL\n);\n--> statement-breakpoint\nALTER TABLE `spaces` ADD `left_out` text;",
  },
  {
    tag: "0020_kept-copies",
    when: 1798044446944,
    sql: "ALTER TABLE `left_spaces` ADD `has_unsent` integer DEFAULT false NOT NULL;--> statement-breakpoint\nALTER TABLE `left_spaces` ADD `copy_seed` text;--> statement-breakpoint\nALTER TABLE `members` ADD `farewell` text;",
  },
  {
    tag: "0021_held-moves",
    when: 1798125570042,
    sql: "CREATE TABLE `held_moves` (\n\t`id` text PRIMARY KEY NOT NULL,\n\t`kind` text NOT NULL,\n\t`copy_id` text NOT NULL,\n\t`move_id` text NOT NULL,\n\t`is_accepted` integer DEFAULT false NOT NULL,\n\t`previous_clock` text,\n\t`deletion_clock` text NOT NULL\n);\n",
  },
]
