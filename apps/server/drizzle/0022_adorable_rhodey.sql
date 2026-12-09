CREATE TABLE `mail_senders` (
	`id` text PRIMARY KEY NOT NULL,
	`pattern` text NOT NULL,
	`verdict` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `mail_senders_pattern_unique` ON `mail_senders` (`pattern`);--> statement-breakpoint
ALTER TABLE `mails` ADD `ai_state` text DEFAULT 'offen' NOT NULL;--> statement-breakpoint
ALTER TABLE `mails` ADD `summary` text;--> statement-breakpoint
ALTER TABLE `mails` ADD `important` integer;--> statement-breakpoint
ALTER TABLE `mails` ADD `reason` text;--> statement-breakpoint
ALTER TABLE `mails` ADD `important_by` text;--> statement-breakpoint
ALTER TABLE `mails` ADD `push_state` text DEFAULT 'nie' NOT NULL;