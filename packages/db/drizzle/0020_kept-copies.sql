ALTER TABLE `left_spaces` ADD `has_unsent` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `left_spaces` ADD `copy_seed` text;--> statement-breakpoint
ALTER TABLE `members` ADD `farewell` text;