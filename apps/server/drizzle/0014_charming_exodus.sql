CREATE TABLE `home_widgets` (
	`id` text PRIMARY KEY NOT NULL,
	`type` text NOT NULL,
	`source` text NOT NULL,
	`config` text NOT NULL,
	`size` text NOT NULL,
	`position_phone` integer NOT NULL,
	`position_desktop` integer NOT NULL,
	`pinned` integer DEFAULT false NOT NULL,
	`visibility` text NOT NULL,
	`updated_at` text NOT NULL
);
