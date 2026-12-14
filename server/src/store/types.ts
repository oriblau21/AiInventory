import type { AppStats, AppUserStats, DailyCount, Verdict } from '../domain/apps.js';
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
  /** All app rollups of a tenant (one row per app; bounded by the number of apps). */
  listApps(tenantId: string): Promise<AppStats[]>;
  /** One app's rollup, or null when the tenant never used it. */
  getApp(tenantId: string, appDomain: string): Promise<AppStats | null>;
  /** Distinct users of a tenant across all apps (denominator for "reach"). */
  countTenantUsers(tenantId: string): Promise<number>;
  /** Heaviest users of an app, most events first. */
  topUsers(tenantId: string, appDomain: string, limit: number): Promise<AppUserStats[]>;
  /** Per-day counts on or after `fromDay` (YYYY-MM-DD); days without events are absent. */
  dailyCounts(tenantId: string, appDomain: string, fromDay: string): Promise<DailyCount[]>;
  /** Sets the verdict; returns the updated row, or null when the app is unknown. */
  setVerdict(tenantId: string, appDomain: string, verdict: Verdict, at: number): Promise<AppStats | null>;
  /** Throws (503) when the database cannot serve requests. */
  ping(): Promise<void>;
  close(): Promise<void>;
}
