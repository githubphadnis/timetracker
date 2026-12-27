import { z } from 'zod';
import { workDateSchema, timeSchema, monthSchema, isValidTimeZone } from './time.js';

export { workDateSchema, monthSchema };

export const userSchema = z.object({
  id: z.number().int().positive(),
  name: z.string().min(1),
  label: z.string().nullable(),
  role: z.enum(['member', 'admin']),
});

/**
 * A roster entry from SEED_USERS (`name:label:role:pin`).
 * The PIN is validated as a 4-character string (R12): leading zeros are significant.
 */
export const seedUserSchema = z.object({
  name: z.string().trim().min(1).max(80),
  label: z.string().trim().min(1).max(80).nullable(),
  role: z.enum(['member', 'admin']),
  pin: z.string().regex(/^\d{4}$/, 'PIN must be exactly 4 digits'),
});

export const dateRangeSchema = z
  .object({
    from: workDateSchema,
    to: workDateSchema,
  })
  .refine((value) => value.from <= value.to, { message: 'from must be on or before to' });

const pinSchema = z.string().regex(/^\d{4}$/, 'PIN must be exactly 4 digits');

export const loginSchema = z.object({
  userId: z.coerce.number().int().positive(),
  pin: pinSchema,
});

export const changePinSchema = z.object({
  currentPin: pinSchema,
  newPin: pinSchema,
});

const shiftMinutesSchema = z.union([z.literal(480), z.literal(600), z.literal(720)]);
const overtimeGraceMinutesSchema = z.union([z.literal(15), z.literal(30)]);
const moneyMinorSchema = z.number().int().min(0);

const payTermsBaseShape = {
  shiftMinutes: shiftMinutesSchema,
  overtimeGraceMinutes: overtimeGraceMinutesSchema.default(15),
  overtimeEnabled: z.boolean().default(true),
  monthlySalaryMinor: moneyMinorSchema.nullable().default(null),
  overtimeHourlyMinor: moneyMinorSchema.nullable().default(null),
};

type PayTermsShape = {
  overtimeEnabled: boolean;
  overtimeHourlyMinor: number | null;
};

function refinePayTerms(value: PayTermsShape, ctx: z.RefinementCtx): void {
  if (value.overtimeEnabled && value.overtimeHourlyMinor === null) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['overtimeHourlyMinor'],
      message: 'Overtime hourly rate is required when overtime is enabled',
    });
  }
}

export const adminCreateUserSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    label: z.string().trim().max(80).nullable().optional(),
    role: z.enum(['member', 'admin']).default('member'),
    ...payTermsBaseShape,
  })
  .superRefine(refinePayTerms);

export const adminPatchUserSchema = z.object({
  label: z.string().trim().max(80).nullable().optional(),
  role: z.enum(['member', 'admin']).optional(),
  isActive: z.boolean().optional(),
});

export const adminPutPayTermsSchema = z
  .object({
    ...payTermsBaseShape,
    effectiveFrom: workDateSchema.optional(),
  })
  .superRefine(refinePayTerms);

export const adminPayMonthQuerySchema = z.object({
  month: monthSchema,
});

export const adminPutSettingsSchema = z.object({
  timeZone: z
    .string()
    .trim()
    .min(1)
    .refine(isValidTimeZone, { message: 'Choose a valid time zone' }),
});

export const mePayQuerySchema = z.object({
  month: monthSchema.optional(),
});

export const entrySchema = z.object({
  id: z.number().int().positive(),
  userId: z.number().int().positive(),
  workDate: workDateSchema,
  startAt: z.number().int().positive(),
  endAt: z.number().int().nonnegative().nullable(),
  note: z.string().max(500).nullable(),
  source: z.enum(['clock', 'manual']),
  idempotencyKey: z.string().nullable(),
  modified: z.boolean(),
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative(),
  deletedAt: z.number().int().nonnegative().nullable(),
});

export const clockInSchema = z.object({
  idempotencyKey: z.string().uuid().optional(),
});

export const clockOutSchema = z.object({
  idempotencyKey: z.string().uuid().optional(),
});

export const resolveOpenSchema = z.object({
  endedAt: z.coerce.number().int().nonnegative(),
  clockInNow: z.boolean().default(false),
});

export const createEntrySchema = z.object({
  workDate: workDateSchema,
  startTime: timeSchema,
  endTime: timeSchema,
  note: z.string().max(500).optional(),
});

export const patchEntrySchema = z.object({
  workDate: workDateSchema.optional(),
  startTime: timeSchema.optional(),
  endTime: timeSchema.optional(),
  note: z.string().max(500).optional(),
});

export const exportRangeSchema = z
  .object({
    from: workDateSchema,
    to: workDateSchema,
    userId: z.coerce.number().int().positive(),
  })
  .refine((value) => value.from <= value.to, { message: 'from must be on or before to' });

export const summaryRangeSchema = dateRangeSchema;

export type User = z.infer<typeof userSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type ChangePinInput = z.infer<typeof changePinSchema>;
export type Entry = z.infer<typeof entrySchema>;
export type ClockInInput = z.infer<typeof clockInSchema>;
export type ClockOutInput = z.infer<typeof clockOutSchema>;
export type ResolveOpenInput = z.infer<typeof resolveOpenSchema>;
export type CreateEntryInput = z.infer<typeof createEntrySchema>;
export type PatchEntryInput = z.infer<typeof patchEntrySchema>;
export type ExportRangeInput = z.infer<typeof exportRangeSchema>;
export type DateRangeInput = z.infer<typeof dateRangeSchema>;
export type SeedUserInput = z.infer<typeof seedUserSchema>;

export type AdminCreateUserInput = z.infer<typeof adminCreateUserSchema>;
export type AdminPatchUserInput = z.infer<typeof adminPatchUserSchema>;
export type AdminPutPayTermsInput = z.infer<typeof adminPutPayTermsSchema>;
export type AdminPutSettingsInput = z.infer<typeof adminPutSettingsSchema>;

export const ERROR_CODES = {
  INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
  LOCKED_OUT: 'LOCKED_OUT',
  ALREADY_CLOCKED_IN: 'ALREADY_CLOCKED_IN',
  NOT_CLOCKED_IN: 'NOT_CLOCKED_IN',
  VALIDATION_FAILED: 'VALIDATION_FAILED',
  ENTRY_OVERLAP: 'ENTRY_OVERLAP',
  NOT_FOUND: 'NOT_FOUND',
  FORBIDDEN: 'FORBIDDEN',
  UNAUTHORIZED: 'UNAUTHORIZED',
  TOO_MANY_REQUESTS: 'TOO_MANY_REQUESTS',
  PIN_CHANGE_REQUIRED: 'PIN_CHANGE_REQUIRED',
  CONFLICT: 'CONFLICT',
  LAST_ADMIN: 'LAST_ADMIN',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
} as const;

export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];
