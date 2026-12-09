CREATE TABLE `shared_items` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`title` text,
	`text` text,
	`url` text,
	`document_id` text,
	`opened_at` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `shared_items_open` ON `shared_items` (`opened_at`,`created_at`);