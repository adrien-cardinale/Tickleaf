CREATE TABLE `held_moves` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`copy_id` text NOT NULL,
	`move_id` text NOT NULL,
	`is_accepted` integer DEFAULT false NOT NULL,
	`previous_clock` text,
	`deletion_clock` text NOT NULL
);
