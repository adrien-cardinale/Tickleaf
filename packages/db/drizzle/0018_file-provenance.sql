CREATE TABLE `file_grants` (
	`space_id` text NOT NULL,
	`sha256` text NOT NULL,
	PRIMARY KEY(`space_id`, `sha256`)
);
--> statement-breakpoint
CREATE TABLE `file_origins` (
	`id` text PRIMARY KEY NOT NULL,
	`sha256` text NOT NULL,
	`from_id` text NOT NULL,
	`from_space_id` text
);
--> statement-breakpoint
ALTER TABLE `attachments` ADD `moved_to` text;--> statement-breakpoint
INSERT OR IGNORE INTO `file_grants` (`space_id`, `sha256`) SELECT `space_id`, `sha256` FROM `attachments` WHERE `space_id` IS NOT NULL;
