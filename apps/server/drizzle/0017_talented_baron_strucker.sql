CREATE TABLE `usage_events` (
	`id` text PRIMARY KEY NOT NULL,
	`widget_id` text NOT NULL,
	`kind` text NOT NULL,
	`at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `usage_events_widget` ON `usage_events` (`widget_id`,`at`);