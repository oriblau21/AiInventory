import { get, includes, isError, isString, some, startsWith } from 'lodash-es';
import { appError } from '../../errors/index.js';
import type { DriverErrorMapper } from '../errors.js';

const sqliteCode = (error: unknown): string | undefined => {
  const code: unknown = get(error, 'code');
  return isString(code) && startsWith(code, 'SQLITE_') ? code : undefined;
};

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

export const mapSqliteError: DriverErrorMapper = (error) => {
  const code = sqliteCode(error);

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
