CREATE TABLE `mail_accounts` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`name` text NOT NULL,
	`color` text,
	`address` text,
	`include` integer DEFAULT true NOT NULL,
	`access` text DEFAULT 'lesen' NOT NULL,
	`cursor` text,
	`uidvalidity` text,
	`last_fetch_at` text,
	`last_error` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `mail_proposals` (
	`id` text PRIMARY KEY NOT NULL,
	`mail_id` text NOT NULL,
	`kind` text NOT NULL,
	`label` text NOT NULL,
	`payload` text,
	`status` text DEFAULT 'offen' NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`mail_id`) REFERENCES `mails`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `mail_proposals_mail` ON `mail_proposals` (`mail_id`);--> statement-breakpoint
CREATE TABLE `mails` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`external_id` text NOT NULL,
	`thread_id` text,
	`uidvalidity` text,
	`from_header` text NOT NULL,
	`subject` text NOT NULL,
	`date` text NOT NULL,
	`read` integer DEFAULT false NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `mail_accounts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `mails_account_external` ON `mails` (`account_id`,`external_id`);--> statement-breakpoint
CREATE INDEX `mails_date` ON `mails` (`date`);