-- Rows written before the clocks existed: all their fields date from the last change of the row, and of two changes of the
-- same instant, the later one in the log counts. The columns that did not exist yet hold nobody's choice.
-- The same rows read from the log get the same clocks: see withLegacyClock.
UPDATE `projects` SET `clocks` = json_object('*', strftime('%Y-%m-%dT%H:%M:%f', `updated_at`) || printf('%06dZ', min(coalesce(`sync_version`, 0), 999999)), 'source', '1970-01-01T00:00:00.000Z') WHERE `clocks` = '{}';
--> statement-breakpoint
UPDATE `sections` SET `clocks` = json_object('*', strftime('%Y-%m-%dT%H:%M:%f', `updated_at`) || printf('%06dZ', min(coalesce(`sync_version`, 0), 999999))) WHERE `clocks` = '{}';
--> statement-breakpoint
UPDATE `tasks` SET `clocks` = json_object('*', strftime('%Y-%m-%dT%H:%M:%f', `updated_at`) || printf('%06dZ', min(coalesce(`sync_version`, 0), 999999)), 'labels', '1970-01-01T00:00:00.000Z', 'links', '1970-01-01T00:00:00.000Z', 'assigneeId', '1970-01-01T00:00:00.000Z', 'createdBy', '1970-01-01T00:00:00.000Z', 'completedBy', '1970-01-01T00:00:00.000Z', 'source', '1970-01-01T00:00:00.000Z') WHERE `clocks` = '{}';
--> statement-breakpoint
UPDATE `favorite_places` SET `clocks` = json_object('*', strftime('%Y-%m-%dT%H:%M:%f', `updated_at`) || printf('%06dZ', min(coalesce(`sync_version`, 0), 999999))) WHERE `clocks` = '{}';
