CREATE TABLE `entries` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`work_date` text NOT NULL,
	`start_at` integer NOT NULL,
	`end_at` integer,
	`note` text,
	`source` text NOT NULL,
	`idempotency_key` text,
	`modified` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `entries_one_open_per_user` ON `entries` (`user_id`) WHERE "entries"."end_at" IS NULL AND "entries"."deleted_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `entries_user_idempotency` ON `entries` (`user_id`,`idempotency_key`) WHERE "entries"."idempotency_key" IS NOT NULL;--> statement-breakpoint
CREATE INDEX `entries_user_date` ON `entries` (`user_id`,`work_date`) WHERE "entries"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX `entries_date` ON `entries` (`work_date`) WHERE "entries"."deleted_at" IS NULL;--> statement-breakpoint
CREATE TABLE `sessions` (
	`token_hash` text PRIMARY KEY NOT NULL,
	`user_id` integer NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `sessions_user` ON `sessions` (`user_id`);--> statement-breakpoint
CREATE TABLE `users` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`label` text,
	`role` text DEFAULT 'member' NOT NULL,
	`pin_hash` text NOT NULL,
	`failed_attempts` integer DEFAULT 0 NOT NULL,
	`locked_until` integer,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_name_unique` ON `users` (`name`);