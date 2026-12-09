CREATE TABLE `documents` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`category` text DEFAULT 'sonstiges' NOT NULL,
	`private` integer DEFAULT false NOT NULL,
	`file_path` text NOT NULL,
	`page_count` integer NOT NULL,
	`size_bytes` integer NOT NULL,
	`sha256` text NOT NULL,
	`deleted_at` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `documents_category` ON `documents` (`category`);--> statement-breakpoint
CREATE INDEX `documents_sha` ON `documents` (`sha256`);