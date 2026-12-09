CREATE TABLE `collection_records` (
	`id` text PRIMARY KEY NOT NULL,
	`collection_id` text NOT NULL,
	`values` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`deleted_at` text
);
--> statement-breakpoint
CREATE INDEX `collection_records_cd` ON `collection_records` (`collection_id`,`deleted_at`);--> statement-breakpoint
CREATE TABLE `collection_versions` (
	`id` text PRIMARY KEY NOT NULL,
	`collection_id` text NOT NULL,
	`version` integer NOT NULL,
	`definition` text NOT NULL,
	`change_class` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`created_by` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `collection_versions_cv` ON `collection_versions` (`collection_id`,`version`);--> statement-breakpoint
CREATE TABLE `collections` (
	`id` text PRIMARY KEY NOT NULL,
	`feat_id` text NOT NULL,
	`definition` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `collections_feat_id_unique` ON `collections` (`feat_id`);