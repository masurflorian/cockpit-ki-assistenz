CREATE TABLE `notification_log` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`ref_key` text NOT NULL,
	`sent_at` text NOT NULL,
	`devices` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `notification_log_ref` ON `notification_log` (`kind`,`ref_key`);