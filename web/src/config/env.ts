import { z } from 'zod';

const LOG_LEVELS = ['debug', 'info', 'warn', 'error'] as const;
const LOG_SINKS = ['console', 'sentry', 'mixpanel'] as const;

const optionalString = z
  .string()
  .optional()
  .transform((value) => (value && value.trim().length > 0 ? value.trim() : undefined));

export const clientEnvSchema = z.object({
  VITE_API_BASE_URL: z.string().trim().min(1).default('/api'),
  VITE_LOG_LEVEL: z.enum(LOG_LEVELS).default('info'),
  VITE_LOG_SINKS: z
    .string()
    .default('console')
    .transform((raw) =>
      raw
        .split(',')
        .map((part) => part.trim())
        .filter((part) => part.length > 0),
    )
    .pipe(z.array(z.enum(LOG_SINKS))),
  VITE_SENTRY_DSN: optionalString,
  VITE_MIXPANEL_TOKEN: optionalString,
});

export type ClientEnv = z.infer<typeof clientEnvSchema>;

/**
 * Validates the bundled VITE_* config. Unlike the server we do not crash on
 * a bad value: the UI logs the problem and falls back to safe defaults.
 */
export function parseClientEnv(source: Record<string, unknown>): {
  env: ClientEnv;
  issues: string[];
} {
  const result = clientEnvSchema.safeParse(source);
  if (result.success) return { env: result.data, issues: [] };
  return {
    env: clientEnvSchema.parse({}),
    issues: result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`),
  };
}

export const { env, issues: envIssues } = parseClientEnv(import.meta.env);
