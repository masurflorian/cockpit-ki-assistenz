CREATE TABLE `google_auth` (
	`id` text PRIMARY KEY NOT NULL,
	`email` text,
	`scopes` text NOT NULL,
	`refresh_token_enc` text NOT NULL,
	`access_token_enc` text,
	`access_expires_at` text,
	`connected_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `google_event_map` (
	`event_id` text PRIMARY KEY NOT NULL,
	`google_id` text NOT NULL,
	`hash` text NOT NULL,
	`synced_at` text NOT NULL
);
