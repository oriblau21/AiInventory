import { get, includes, isError, isString, some, startsWith } from 'lodash-es';
import { appError } from '../../errors/index.js';
import type { DriverErrorMapper } from '../errors.js';

/** SQLite result codes (better-sqlite3 exposes them as `error.code`). */
const sqliteCode = (error: unknown): string | undefined => {
  const code: unknown = get(error, 'code');
  return isString(code) && startsWith(code, 'SQLITE_') ? code : undefined;
};

/** Codes meaning "the database can't serve right now", not "your request is wrong". */
const UNAVAILABLE_PREFIXES = [
  'SQLITE_BUSY',
  'SQLITE_LOCKED',
  'SQLITE_CANTOPEN',
  'SQLITE_IOERR',
  'SQLITE_FULL',
  'SQLITE_READONLY',
  'SQLITE_CORRUPT',
  'SQLITE_NOTADB',
];

/**
 * SQLite → HttpError. Unique/PK violations are a client-visible conflict;
 * lock/IO/disk problems are a 503 the caller may retry; any other
 * constraint means our validation let bad data through, i.e. a bug, so it
 * is left unmapped and surfaces as an unexpected 500.
 */
export const mapSqliteError: DriverErrorMapper = (error) => {
  const code = sqliteCode(error);

  // better-sqlite3 throws a plain TypeError once the connection is closed.
  if (isError(error) && includes(error.message, 'database connection is not open')) {
    return appError(503, 'SERVICE_UNAVAILABLE', 'The database is not available', { cause: error });
  }

  if (code === 'SQLITE_CONSTRAINT_UNIQUE' || code === 'SQLITE_CONSTRAINT_PRIMARYKEY') {
    return appError(409, 'CONFLICT', 'The resource already exists', { cause: error });
  }
  if (code && some(UNAVAILABLE_PREFIXES, (prefix) => startsWith(code, prefix))) {
    return appError(503, 'SERVICE_UNAVAILABLE', 'The database is temporarily unavailable', {
      cause: error,
      details: { retryable: startsWith(code, 'SQLITE_BUSY') || startsWith(code, 'SQLITE_LOCKED') },
    });
  }
  return undefined;
};
