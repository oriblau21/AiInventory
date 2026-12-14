import { describe, expect, it } from 'vitest';
import { parseClientEnv } from '../src/config/env';

describe('client config', () => {
  it('applies defaults', () => {
    expect(parseClientEnv({})).toEqual({ env: { VITE_API_BASE_URL: '/api', VITE_LOG_LEVEL: 'info' }, issues: [] });
  });

  it('falls back to defaults and reports issues instead of crashing the UI', () => {
    const { env, issues } = parseClientEnv({ VITE_LOG_LEVEL: 'loud' });
    expect(env.VITE_LOG_LEVEL).toBe('info');
    expect(issues[0]).toContain('VITE_LOG_LEVEL');
  });
});
