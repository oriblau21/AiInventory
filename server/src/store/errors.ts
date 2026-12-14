import { AppError } from '../errors/index.js';

/**
 * Translates one driver's native errors into AppErrors. Each store driver
 * ships its own mapper (see sqlite/errors.ts), so routes and services only
 * ever see AppError, whatever database sits underneath.
 */
export type DriverErrorMapper = (error: unknown) => AppError;

/**
 * Runs a store operation and translates any failure with the driver's mapper.
 * Every public store method goes through this, so there is exactly one place
 * per driver where database errors become HTTP-meaningful errors.
 */
export function withStoreErrors<T>(mapError: DriverErrorMapper, operation: () => T): T {
  try {
    return operation();
  } catch (error) {
    throw error instanceof AppError ? error : mapError(error);
  }
}

/** Async variant for drivers with promise-based APIs. */
export async function withStoreErrorsAsync<T>(
  mapError: DriverErrorMapper,
  operation: () => Promise<T>,
): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    throw error instanceof AppError ? error : mapError(error);
  }
}
