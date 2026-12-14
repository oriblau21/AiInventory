import { join, map } from 'lodash-es';
import { z } from 'zod';

const LOG_LEVELS = ['debug', 'info', 'warn', 'error'] as const;

export const clientEnvSchema = z.object({
  VITE_API_BASE_URL: z.string().trim().min(1).default('/api'),
  VITE_LOG_LEVEL: z.enum(LOG_LEVELS).default('info'),
});

export type ClientEnv = z.infer<typeof clientEnvSchema>;

export function parseClientEnv(source: Record<string, unknown>): {
  env: ClientEnv;
  issues: string[];
} {
  const result = clientEnvSchema.safeParse(source);
  if (result.success) return { env: result.data, issues: [] };
  return {
    env: clientEnvSchema.parse({}),
    issues: map(result.error.issues, (issue) => `${join(issue.path, '.')}: ${issue.message}`),
  };
}

export const { env, issues: envIssues } = parseClientEnv(import.meta.env);
