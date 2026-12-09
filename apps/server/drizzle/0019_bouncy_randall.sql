CREATE TABLE `catalog_wishes` (
	`id` text PRIMARY KEY NOT NULL,
	`text` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `feat_templates` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`icon` text NOT NULL,
	`folder_key` text NOT NULL,
	`definition` text NOT NULL,
	`created_at` text NOT NULL
);
