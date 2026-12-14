import type { AppStats, AppUserStats, DailyCount, Verdict } from '../domain/apps.js';
import type { DiscoveryEvent, IngestResult } from '../domain/events.js';

export enum DbDriver {
  Sqlite = 'sqlite',
}

export interface InventoryStore {
  readonly driver: DbDriver;

  ingestEvents(events: readonly DiscoveryEvent[]): Promise<IngestResult>;

  listTenants(): Promise<string[]>;

  listApps(tenantId: string): Promise<AppStats[]>;

  topUsers(tenantId: string, appDomain: string, limit: number): Promise<AppUserStats[]>;

  dailyCounts(tenantId: string, appDomain: string, fromDay: string): Promise<DailyCount[]>;

  setVerdict(tenantId: string, appDomain: string, verdict: Verdict, at: number): Promise<AppStats | null>;

  ping(): Promise<void>;
  close(): Promise<void>;
}
