-- Rows written before the clocks existed: all their fields date from the last change of the row.
UPDATE `projects` SET `clocks` = json_object('*', `updated_at`) WHERE `clocks` = '{}' AND `updated_at` <> `created_at`;
--> statement-breakpoint
UPDATE `sections` SET `clocks` = json_object('*', `updated_at`) WHERE `clocks` = '{}' AND `updated_at` <> `created_at`;
--> statement-breakpoint
UPDATE `tasks` SET `clocks` = json_object('*', `updated_at`) WHERE `clocks` = '{}' AND `updated_at` <> `created_at`;
--> statement-breakpoint
UPDATE `favorite_places` SET `clocks` = json_object('*', `updated_at`) WHERE `clocks` = '{}' AND `updated_at` <> `created_at`;
