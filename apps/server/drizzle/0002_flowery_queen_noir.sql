CREATE TABLE `chat_usage` (
	`id` text PRIMARY KEY NOT NULL,
	`session_id` text,
	`model` text NOT NULL,
	`input_tokens` integer DEFAULT 0 NOT NULL,
	`output_tokens` integer DEFAULT 0 NOT NULL,
	`cost_usd` real,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `chat_usage_created` ON `chat_usage` (`created_at`);