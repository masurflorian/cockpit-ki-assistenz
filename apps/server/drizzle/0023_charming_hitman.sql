CREATE TABLE `mail_archives` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`external_ids` text NOT NULL,
	`groups` text NOT NULL,
	`state` text NOT NULL,
	`error` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `mail_accounts`(`id`) ON UPDATE no action ON DELETE cascade
);
