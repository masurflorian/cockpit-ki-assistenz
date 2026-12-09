CREATE TABLE `contracts` (
	`id` text PRIMARY KEY NOT NULL,
	`document_id` text,
	`provider` text NOT NULL,
	`title` text,
	`contract_number` text,
	`cost_cents` integer,
	`cost_interval` text,
	`start_date` text,
	`term_months` integer,
	`notice_value` integer,
	`notice_unit` text,
	`renew_months` integer,
	`cancel_by_fixed` text,
	`notes` text,
	`status` text DEFAULT 'laeuft' NOT NULL,
	`ends_on` text,
	`cancel_by` text,
	`cancel_by_computed` integer DEFAULT false NOT NULL,
	`todo_id` text,
	`event_id` text,
	`deleted_at` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `contracts_cancel_by` ON `contracts` (`cancel_by`);