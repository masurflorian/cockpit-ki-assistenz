CREATE TABLE `events` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`notes` text,
	`location` text,
	`start_date` text NOT NULL,
	`end_date` text NOT NULL,
	`all_day` integer DEFAULT false NOT NULL,
	`start_time` text,
	`end_time` text,
	`recurrence_json` text,
	`source` text DEFAULT 'manuell' NOT NULL,
	`external_id` text,
	`external_calendar` text,
	`deleted_at` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `events_start` ON `events` (`start_date`);