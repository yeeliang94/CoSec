-- A person may belong to several teams, so membership moves from one column on the person to a
-- list of pairs. Everyone keeps the team they were in, and each team's lead joins their own team.
CREATE TABLE `team_members` (
	`team_id` text NOT NULL,
	`user_id` text NOT NULL,
	PRIMARY KEY (`team_id`, `user_id`),
	FOREIGN KEY (`team_id`) REFERENCES `teams`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `team_members_user` ON `team_members` (`user_id`);
--> statement-breakpoint
INSERT OR IGNORE INTO `team_members` (`team_id`, `user_id`)
  SELECT `team_id`, `id` FROM `user` WHERE `team_id` IS NOT NULL;
--> statement-breakpoint
INSERT OR IGNORE INTO `team_members` (`team_id`, `user_id`)
  SELECT `id`, `lead_id` FROM `teams` WHERE `lead_id` IS NOT NULL;
--> statement-breakpoint
ALTER TABLE `user` DROP COLUMN `team_id`;
