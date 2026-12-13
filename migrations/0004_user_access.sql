-- Access becomes one of three levels instead of a stored list of capabilities, and every
-- person may open every company. Each person gains a title, a team and who they report to.
CREATE TABLE `teams` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`lead_id` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`lead_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `teams_name_unique` ON `teams` (lower("name"));
--> statement-breakpoint
ALTER TABLE `user` ADD `access` text DEFAULT 'member' NOT NULL;
--> statement-breakpoint
-- Anyone who could manage users was an Admin; Admins become System admins.
UPDATE `user` SET `access` = 'system_admin' WHERE `capabilities` LIKE '%"manage_users"%';
--> statement-breakpoint
ALTER TABLE `user` ADD `title` text;
--> statement-breakpoint
ALTER TABLE `user` ADD `team_id` text REFERENCES `teams`(`id`) ON DELETE set null;
--> statement-breakpoint
ALTER TABLE `user` ADD `reports_to` text REFERENCES `user`(`id`) ON DELETE set null;
--> statement-breakpoint
ALTER TABLE `user` DROP COLUMN `capabilities`;
--> statement-breakpoint
ALTER TABLE `user` DROP COLUMN `company_ids`;
