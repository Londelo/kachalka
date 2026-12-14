CREATE TABLE IF NOT EXISTS `cleared_days` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`date` text NOT NULL,
	`created_at` integer DEFAULT '"2026-12-07T16:17:57.602Z"' NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `cleared_day_unique` ON `cleared_days` (`user_id`,`date`);
