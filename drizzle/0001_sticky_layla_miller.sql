CREATE TABLE `user_pay_terms` (
	`user_id` integer NOT NULL,
	`effective_from` text NOT NULL,
	`shift_minutes` integer NOT NULL,
	`overtime_grace_minutes` integer DEFAULT 15 NOT NULL,
	`overtime_enabled` integer DEFAULT true NOT NULL,
	`monthly_salary_minor` integer,
	`overtime_hourly_minor` integer,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`user_id`, `effective_from`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `user_pay_terms_user` ON `user_pay_terms` (`user_id`);--> statement-breakpoint
ALTER TABLE `users` ADD `must_change_pin` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `users` ADD `initial_pin` text;