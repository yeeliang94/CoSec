-- Bulk import reader: a running total of tokens used per day, who is reading, and when a company
-- that hit a gateway problem may be tried again.
CREATE TABLE `import_usage` (
	`day` text PRIMARY KEY NOT NULL,
	`tokens` integer NOT NULL
);
--> statement-breakpoint
INSERT INTO `import_usage` (`day`, `tokens`)
SELECT `used`.`key`, SUM(`used`.`value`)
FROM `import_companies`, json_each(`import_companies`.`data`, '$.run.usageByDay') AS `used`
GROUP BY `used`.`key`;
--> statement-breakpoint
CREATE TABLE `import_readers` (
	`id` text PRIMARY KEY NOT NULL,
	`seen_at` integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE `import_companies` ADD `retry_at` integer;
