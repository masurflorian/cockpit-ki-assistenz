CREATE TABLE `feat_rule_runs` (
	`id` text PRIMARY KEY NOT NULL,
	`rule_id` text NOT NULL,
	`at` text NOT NULL,
	`day` text NOT NULL,
	`record_id` text,
	`result` text NOT NULL,
	`activity_id` text,
	`message` text,
	`payload` text
);
--> statement-breakpoint
CREATE INDEX `feat_rule_runs_rule` ON `feat_rule_runs` (`rule_id`,`day`);--> statement-breakpoint
CREATE TABLE `feat_rules` (
	`id` text PRIMARY KEY NOT NULL,
	`feat_id` text NOT NULL,
	`name` text NOT NULL,
	`definition` text NOT NULL,
	`paused` integer DEFAULT false NOT NULL,
	`daily_limit` integer DEFAULT 10 NOT NULL,
	`created_by` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `feat_rules_feat` ON `feat_rules` (`feat_id`);