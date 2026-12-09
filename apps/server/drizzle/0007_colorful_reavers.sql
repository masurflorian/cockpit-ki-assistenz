ALTER TABLE `documents` ADD `text` text;--> statement-breakpoint
ALTER TABLE `documents` ADD `read_status` text DEFAULT 'neu' NOT NULL;--> statement-breakpoint
ALTER TABLE `documents` ADD `read_error` text;--> statement-breakpoint
ALTER TABLE `documents` ADD `suggestion_json` text;