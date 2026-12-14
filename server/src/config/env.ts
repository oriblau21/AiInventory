import { z } from 'zod';

/**
 * Environment configuration. Every setting the server reads from the
 * environment is declared and validated here, so a bad .env fails fast at
 * startup with a readable message instead of failing later at runtime.
 */

const LOG_LEVELS = ['debug', 'info', 'warn', 'error'] as const;
const LOG_SINKS = ['console', 'sentry', 'mixpanel'] as const;

/** Store drivers the server knows how to build. Extend when adding a driver. */
export const DB_DRIVERS = ['sqlite'] as const;

const commaList = <T extends string>(values: readonly [T, ...T[]]) =>
  z
    .string()
    .transform((raw) =>
      raw
        .split(',')
        .map((part) => part.trim())
        .filter((part) => part.length > 0),
    )
    .pipe(z.array(z.enum(values)));

const optionalString = z
  .string()
  .optional()
  .transform((value) => (value && value.trim().length > 0 ? value.trim() : undefined));

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),

  DB_DRIVER: z.enum(DB_DRIVERS).default('sqlite'),
  DB_URL: z.string().trim().min(1).default('./data/inventory.db'),

  LOG_LEVEL: z.enum(LOG_LEVELS).default('info'),
  LOG_SINKS: commaList(LOG_SINKS).default(['console']),
  LOG_FORMAT: z.enum(['json', 'pretty']).default('pretty'),
  SENTRY_DSN: optionalString,
  MIXPANEL_TOKEN: optionalString,

  CORS_ORIGINS: z
    .string()
    .transform((raw) =>
      raw
        .split(',')
        .map((origin) => origin.trim())
        .filter((origin) => origin.length > 0),
    )
    .default(['http://localhost:5173']),
});

export type Env = z.infer<typeof envSchema>;
export type LogLevel = (typeof LOG_LEVELS)[number];
export type LogSinkName = (typeof LOG_SINKS)[number];

export class ConfigError extends Error {
  override readonly name = 'ConfigError';
}

/** Parses an env-like record. Pure, so tests can pass their own values. */
export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const issues = result.error.issues
      .map((issue) => `  - ${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('\n');
    throw new ConfigError(`Invalid environment configuration:\n${issues}`);
  }
  return result.data;
}
