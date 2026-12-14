import { describe, expect, it } from 'vitest';
import { ConfigError, parseEnv } from '../src/config/index.js';
import { createSink, LogSinkType } from '../src/logger/index.js';

describe('config: parseEnv', () => {
  it('applies defaults for an empty environment', () => {
    expect(parseEnv({})).toMatchObject({
      NODE_ENV: 'development',
      PORT: 4000,
      DB_DRIVER: 'sqlite',
      DB_URL: './data/inventory.db',
      LOG_LEVEL: 'info',
      LOG_SINKS: ['console'],
      LOG_FORMAT: 'pretty',
      CORS_ORIGINS: ['http://localhost:5173'],
    });
  });

  it('parses comma separated lists, trimming blanks', () => {
    const env = parseEnv({ LOG_SINKS: ' console , ,', CORS_ORIGINS: 'http://a.com, http://b.com ,' });
    expect(env.LOG_SINKS).toEqual(['console']);
    expect(env.CORS_ORIGINS).toEqual(['http://a.com', 'http://b.com']);
  });

  it('coerces PORT to a number', () => {
    expect(parseEnv({ PORT: '8080' }).PORT).toBe(8080);
  });

  it('reports every invalid value at once', () => {
    const bad = { PORT: 'abc', DB_DRIVER: 'mongo', LOG_LEVEL: 'loud', LOG_SINKS: 'console,carrier-pigeon' };
    expect(() => parseEnv(bad)).toThrow(ConfigError);
    try {
      parseEnv(bad);
    } catch (error) {
      const message = (error as Error).message;
      for (const key of ['PORT', 'DB_DRIVER', 'LOG_LEVEL', 'LOG_SINKS']) expect(message).toContain(key);
    }
  });

  it.each(['0', '70000', '-1', '1.5'])('rejects out-of-range PORT %s', (port) => {
    expect(() => parseEnv({ PORT: port })).toThrow(ConfigError);
  });

  it('rejects an empty DB_URL', () => {
    expect(() => parseEnv({ DB_URL: '  ' })).toThrow(ConfigError);
  });
});

describe('logger: sink factory', () => {
  it('maps console to pino-pretty in pretty format', () => {
    const sink = createSink(LogSinkType.Console, parseEnv({ LOG_FORMAT: 'pretty', LOG_LEVEL: 'warn' }));
    expect(sink).toMatchObject({ target: 'pino-pretty', level: 'warn' });
  });

  it('maps console to JSON on stdout in json format', () => {
    const sink = createSink(LogSinkType.Console, parseEnv({ LOG_FORMAT: 'json' }));
    expect(sink).toMatchObject({ target: 'pino/file', options: { destination: 1 } });
  });
});
