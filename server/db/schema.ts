import { sql } from 'drizzle-orm';
import { sqliteTable, integer, text, index, uniqueIndex, primaryKey } from 'drizzle-orm/sqlite-core';

export const users = sqliteTable('users', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull().unique(),
  label: text('label'),
  role: text('role', { enum: ['member', 'admin'] }).notNull().default('member'),
  pinHash: text('pin_hash').notNull(),
  failedAttempts: integer('failed_attempts').notNull().default(0),
  lockedUntil: integer('locked_until'),
  isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
  mustChangePin: integer('must_change_pin', { mode: 'boolean' }).notNull().default(false),
  initialPin: text('initial_pin'),
  createdAt: integer('created_at').notNull(),
});

export const userPayTerms = sqliteTable(
  'user_pay_terms',
  {
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    effectiveFrom: text('effective_from').notNull(),
    shiftMinutes: integer('shift_minutes').notNull(),
    overtimeGraceMinutes: integer('overtime_grace_minutes').notNull().default(15),
    overtimeEnabled: integer('overtime_enabled', { mode: 'boolean' }).notNull().default(true),
    monthlySalaryMinor: integer('monthly_salary_minor'),
    overtimeHourlyMinor: integer('overtime_hourly_minor'),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.effectiveFrom] }),
    index('user_pay_terms_user').on(table.userId),
  ],
);

export const absences = sqliteTable(
  'absences',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    workDate: text('work_date').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [uniqueIndex('absences_user_date').on(table.userId, table.workDate)],
);

export const appSettings = sqliteTable('app_settings', {
  id: integer('id').primaryKey().default(1),
  timeZone: text('time_zone').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

export const sessions = sqliteTable(
  'sessions',
  {
    tokenHash: text('token_hash').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: integer('created_at').notNull(),
    expiresAt: integer('expires_at').notNull(),
  },
  (table) => [index('sessions_user').on(table.userId)],
);

export const entries = sqliteTable(
  'entries',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    workDate: text('work_date').notNull(),
    startAt: integer('start_at').notNull(),
    endAt: integer('end_at'),
    note: text('note'),
    source: text('source', { enum: ['clock', 'manual'] }).notNull(),
    idempotencyKey: text('idempotency_key'),
    modified: integer('modified', { mode: 'boolean' }).notNull().default(false),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
    deletedAt: integer('deleted_at'),
  },
  (table) => [
    uniqueIndex('entries_one_open_per_user')
      .on(table.userId)
      .where(sql`${table.endAt} IS NULL AND ${table.deletedAt} IS NULL`),
    uniqueIndex('entries_user_idempotency')
      .on(table.userId, table.idempotencyKey)
      .where(sql`${table.idempotencyKey} IS NOT NULL`),
    index('entries_user_date')
      .on(table.userId, table.workDate)
      .where(sql`${table.deletedAt} IS NULL`),
    index('entries_date')
      .on(table.workDate)
      .where(sql`${table.deletedAt} IS NULL`),
  ],
);
