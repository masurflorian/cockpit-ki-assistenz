CREATE TABLE `news_items` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`teaser` text NOT NULL,
	`topline` text,
	`date` text NOT NULL,
	`url` text NOT NULL,
	`ressort` text NOT NULL,
	`region` integer,
	`home_rank` integer,
	`breaking` integer DEFAULT false NOT NULL,
	`image_url` text,
	`image_file` text,
	`fetched_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `news_items_date` ON `news_items` (`date`);--> statement-breakpoint
CREATE TABLE `news_saved` (
	`id` text PRIMARY KEY NOT NULL,
	`item_json` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL
);
