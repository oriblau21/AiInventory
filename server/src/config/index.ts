import dotenv from 'dotenv';
import { parseEnv, type Env } from './env.js';

export { parseEnv, ConfigError } from './env.js';
export type { Env, LogLevel } from './env.js';

export function loadConfig(): Env {
  dotenv.config({ quiet: true });
  return parseEnv(process.env);
}
