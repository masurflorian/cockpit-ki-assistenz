CREATE TABLE `reminders` (
	`id` text PRIMARY KEY NOT NULL,
	`text` text NOT NULL,
	`remind_at` text NOT NULL,
	`sent_at` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `reminders_due` ON `reminders` (`sent_at`,`remind_at`);