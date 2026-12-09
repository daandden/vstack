CREATE TABLE `flow_activity` (
	`id` integer PRIMARY KEY NOT NULL,
	`recorded_since` integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE `flows` ADD `revision_at` integer;
--> statement-breakpoint
ALTER TABLE `flows` ADD `stamped_revision` integer;
--> statement-breakpoint
INSERT INTO `flow_activity` (`id`, `recorded_since`) VALUES (1, CAST(unixepoch('subsec') * 1000 AS integer));