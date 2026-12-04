CREATE TABLE `flow_activity` (
	`id` integer PRIMARY KEY NOT NULL,
	`recorded_since` integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE `flows` ADD `revision_at` integer;
--> statement-breakpoint
INSERT INTO `flow_activity` (`id`, `recorded_since`) VALUES (1, CAST(unixepoch('subsec') * 1000 AS integer));
--> statement-breakpoint
CREATE TRIGGER `flows_activity_insert`
AFTER INSERT ON `flows`
BEGIN
	UPDATE `flows` SET `revision_at` = CAST(unixepoch('subsec') * 1000 AS integer) WHERE `id` = NEW.`id`;
END;
--> statement-breakpoint
CREATE TRIGGER `flows_activity_update`
AFTER UPDATE OF `revision` ON `flows`
WHEN NEW.`revision` > OLD.`revision`
BEGIN
	UPDATE `flows` SET `revision_at` = CAST(unixepoch('subsec') * 1000 AS integer) WHERE `id` = NEW.`id`;
END;