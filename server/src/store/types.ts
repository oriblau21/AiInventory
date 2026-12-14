import type { DiscoveryEvent, IngestResult } from '../domain/events.js';

/** Store drivers the server can build (DB_DRIVER values). */
export enum DbDriver {
  Sqlite = 'sqlite',
}

/**
 * Everything the app needs from persistence. Routes and services depend on
 * this interface only; a new database means a new implementation plus one
 * line in the store factory. Methods are async so drivers with network I/O
 * (Postgres, ClickHouse...) fit without changing callers.
 */
export interface InventoryStore {
  readonly driver: DbDriver;
  /**
   * Stores events idempotently (an event_id is stored once per tenant) and
   * updates the per-app rollups for newly stored events only, atomically.
   */
  ingestEvents(events: readonly DiscoveryEvent[]): Promise<IngestResult>;
  /** Throws (503) when the database cannot serve requests. */
  ping(): Promise<void>;
  close(): Promise<void>;
}
