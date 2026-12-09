CREATE TABLE `chat_proposals` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`session_id` text,
	`payload` text NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`result` text,
	`created_at` text NOT NULL,
	`decided_at` text
);
--> statement-breakpoint
CREATE INDEX `chat_proposals_kind` ON `chat_proposals` (`kind`,`status`);