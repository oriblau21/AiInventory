import { get, isString, some, startsWith } from 'lodash-es';
import { AppError } from '../../errors/index.js';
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
 * SQLite → AppError. Unique/PK violations are a client-visible conflict;
 * lock/IO/disk problems are a 503 the caller may retry; any other
 * constraint means our validation let bad data through, i.e. a bug.
 */
export const mapSqliteError: DriverErrorMapper = (error) => {
  const code = sqliteCode(error);

  if (code === 'SQLITE_CONSTRAINT_UNIQUE' || code === 'SQLITE_CONSTRAINT_PRIMARYKEY') {
    return new AppError('CONFLICT', 'The resource already exists', { cause: error });
  }
  if (code && some(UNAVAILABLE_PREFIXES, (prefix) => startsWith(code, prefix))) {
    return new AppError('SERVICE_UNAVAILABLE', 'The database is temporarily unavailable', {
      cause: error,
      details: { retryable: startsWith(code, 'SQLITE_BUSY') || startsWith(code, 'SQLITE_LOCKED') },
    });
  }
  return new AppError('INTERNAL_ERROR', 'Something went wrong', { cause: error, isOperational: false });
};
