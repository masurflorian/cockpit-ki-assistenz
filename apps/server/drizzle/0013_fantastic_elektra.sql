CREATE TABLE `feats` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`key` text NOT NULL,
	`name` text NOT NULL,
	`icon` text NOT NULL,
	`folder_id` text,
	`position` integer NOT NULL,
	`archived_at` text,
	`created_by` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`private` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `feats_key_unique` ON `feats` (`key`);--> statement-breakpoint
CREATE INDEX `feats_folder` ON `feats` (`folder_id`,`position`);--> statement-breakpoint
CREATE TABLE `folders` (
	`id` text PRIMARY KEY NOT NULL,
	`key` text NOT NULL,
	`name` text NOT NULL,
	`icon` text NOT NULL,
	`parent_id` text,
	`position` integer NOT NULL,
	`pinned_bottom` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `folders_key_unique` ON `folders` (`key`);
--> statement-breakpoint
-- Startbelegung: Standard-Ordner und eingebaute Feats (UMSETZUNG.md 5.1a)
INSERT INTO `folders` (`id`,`key`,`name`,`icon`,`parent_id`,`position`,`pinned_bottom`) VALUES ('f-listen','listen','Listen','liste',NULL,1,0);
--> statement-breakpoint
INSERT INTO `folders` (`id`,`key`,`name`,`icon`,`parent_id`,`position`,`pinned_bottom`) VALUES ('f-papiere','papiere','Papiere','papier',NULL,2,0);
--> statement-breakpoint
INSERT INTO `folders` (`id`,`key`,`name`,`icon`,`parent_id`,`position`,`pinned_bottom`) VALUES ('f-eigenes','eigenes','Eigenes','eigenes',NULL,3,0);
--> statement-breakpoint
INSERT INTO `folders` (`id`,`key`,`name`,`icon`,`parent_id`,`position`,`pinned_bottom`) VALUES ('f-kladde','kladde','Kladde','kladde',NULL,9,1);
--> statement-breakpoint
INSERT INTO `feats` (`id`,`kind`,`key`,`name`,`icon`,`folder_id`,`position`,`archived_at`,`created_by`,`private`) VALUES ('feat-home','builtin','home','Home','home',NULL,0,NULL,'user',0);
--> statement-breakpoint
INSERT INTO `feats` (`id`,`kind`,`key`,`name`,`icon`,`folder_id`,`position`,`archived_at`,`created_by`,`private`) VALUES ('feat-kalender','builtin','kalender','Kalender','kalender',NULL,1,NULL,'user',0);
--> statement-breakpoint
INSERT INTO `feats` (`id`,`kind`,`key`,`name`,`icon`,`folder_id`,`position`,`archived_at`,`created_by`,`private`) VALUES ('feat-todos','builtin','todos','Todos','haken','f-listen',0,NULL,'user',0);
--> statement-breakpoint
INSERT INTO `feats` (`id`,`kind`,`key`,`name`,`icon`,`folder_id`,`position`,`archived_at`,`created_by`,`private`) VALUES ('feat-einkauf','builtin','einkauf','Einkauf','korb','f-listen',1,NULL,'user',0);
--> statement-breakpoint
INSERT INTO `feats` (`id`,`kind`,`key`,`name`,`icon`,`folder_id`,`position`,`archived_at`,`created_by`,`private`) VALUES ('feat-vertraege','builtin','vertraege','Verträge','papier','f-papiere',0,NULL,'user',0);
--> statement-breakpoint
INSERT INTO `feats` (`id`,`kind`,`key`,`name`,`icon`,`folder_id`,`position`,`archived_at`,`created_by`,`private`) VALUES ('feat-dokumente','builtin','dokumente','Dokumente','ordner','f-papiere',1,NULL,'user',0);
--> statement-breakpoint
INSERT INTO `feats` (`id`,`kind`,`key`,`name`,`icon`,`folder_id`,`position`,`archived_at`,`created_by`,`private`) VALUES ('feat-wissen','builtin','wissen','Wissen','buch','f-kladde',0,NULL,'user',0);
--> statement-breakpoint
INSERT INTO `feats` (`id`,`kind`,`key`,`name`,`icon`,`folder_id`,`position`,`archived_at`,`created_by`,`private`) VALUES ('feat-gespraeche','builtin','gespraeche','Gespräche','personen','f-kladde',1,NULL,'user',0);
--> statement-breakpoint
INSERT INTO `feats` (`id`,`kind`,`key`,`name`,`icon`,`folder_id`,`position`,`archived_at`,`created_by`,`private`) VALUES ('feat-aktivitaet','builtin','aktivitaet','Aktivität','puls','f-kladde',2,NULL,'user',0);
--> statement-breakpoint
INSERT INTO `feats` (`id`,`kind`,`key`,`name`,`icon`,`folder_id`,`position`,`archived_at`,`created_by`,`private`) VALUES ('feat-rueckblick','builtin','rueckblick','Rückblick','uhr','f-kladde',3,NULL,'user',0);
--> statement-breakpoint
INSERT INTO `feats` (`id`,`kind`,`key`,`name`,`icon`,`folder_id`,`position`,`archived_at`,`created_by`,`private`) VALUES ('feat-einstellungen','builtin','einstellungen','Einstellungen','werkzeug','f-kladde',4,NULL,'user',0);
