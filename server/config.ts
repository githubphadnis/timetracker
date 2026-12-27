import { z } from 'zod';
import { DEFAULT_TIME_ZONE, isValidTimeZone } from '../shared/time.js';

const supportedCurrencies = new Set<string>(
  typeof (Intl as unknown as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf ===
  'function'
    ? (Intl as unknown as { supportedValuesOf: (key: string) => string[] }).supportedValuesOf('currency')
    : [],
);

const currencySchema = z
  .string()
  .trim()
  .transform((value) => value.toUpperCase())
  .refine(
    (value) => (supportedCurrencies.size > 0 ? supportedCurrencies.has(value) : /^[A-Z]{3}$/.test(value)),
    { message: 'CURRENCY must be a valid ISO 4217 currency code (e.g. INR)' },
  );

const envSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DATA_DIR: z.string().default('./data'),
  APP_TIMEZONE: z
    .string()
    .trim()
    .default(DEFAULT_TIME_ZONE)
    .refine(isValidTimeZone, {
      message: 'APP_TIMEZONE must be a valid IANA time zone (e.g. Asia/Kolkata)',
    }),
  CURRENCY: currencySchema.default('INR'),
  COOKIE_SECURE: z.enum(['auto', 'true', 'false']).default('auto'),
  SESSION_DAYS: z.coerce.number().int().positive().default(30),
  ALERT_FROM_HOUR: z.coerce.number().int().min(0).max(23).default(8),
  ALERT_EVERY_HOURS: z.coerce.number().int().positive().default(1),
  ALERT_MAX_BEEPS: z.coerce.number().int().positive().default(10),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  BACKUP_KEEP: z.coerce.number().int().positive().default(14),
  SEED_USERS: z.string().optional(),
  DATABASE_URL: z.string().optional(),
});

export type Env = z.infer<typeof envSchema>;

export function loadEnv(): Env {
  return envSchema.parse(process.env);
}

export function cookieSecure(env: Env): boolean | 'auto' {
  return env.COOKIE_SECURE === 'true' ? true : env.COOKIE_SECURE === 'false' ? false : 'auto';
}
