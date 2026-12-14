import { isHttpError, type HttpError } from '../errors/index.js';

export type DriverErrorMapper = (error: unknown) => HttpError | undefined;

const translate = (mapError: DriverErrorMapper, error: unknown): unknown =>
  isHttpError(error) ? error : (mapError(error) ?? error);

export function withStoreErrors<T>(mapError: DriverErrorMapper, operation: () => T): T {
  try {
    return operation();
  } catch (error) {
    throw translate(mapError, error);
  }
}

export async function withStoreErrorsAsync<T>(mapError: DriverErrorMapper, operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    throw translate(mapError, error);
  }
}
