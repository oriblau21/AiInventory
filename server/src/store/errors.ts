import { isHttpError, type HttpError } from '../errors/index.js';

/**
 * Translates one driver's native errors into HttpErrors. Each store driver
 * ships its own mapper (see sqlite/errors.ts). Returns undefined for errors
 * it does not recognize, which then surface as unexpected 500s.
 */
export type DriverErrorMapper = (error: unknown) => HttpError | undefined;

const translate = (mapError: DriverErrorMapper, error: unknown): unknown =>
  isHttpError(error) ? error : (mapError(error) ?? error);

/**
 * Runs a store operation and translates any failure with the driver's mapper.
 * Every public store method goes through this, so there is exactly one place
 * per driver where database errors become HTTP-meaningful errors.
 */
export function withStoreErrors<T>(mapError: DriverErrorMapper, operation: () => T): T {
  try {
    return operation();
  } catch (error) {
    throw translate(mapError, error);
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
    throw translate(mapError, error);
  }
}
