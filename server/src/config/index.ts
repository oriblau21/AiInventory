import dotenv from 'dotenv';
import { parseEnv, type Env } from './env.js';

export { parseEnv, ConfigError, DB_DRIVERS } from './env.js';
export type { Env, LogLevel, LogSinkName } from './env.js';

/**
 * Loads `.env` (without overriding variables already set in the process,
 * so the shell and CI always win) and returns the validated config.
 */
export function loadConfig(): Env {
  dotenv.config({ quiet: true });
  return parseEnv(process.env);
}
