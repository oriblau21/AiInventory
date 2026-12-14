/** Review state of an app. Every newly discovered app starts unreviewed. */
export enum Verdict {
  Unreviewed = 'unreviewed',
  Allowed = 'allowed',
  Blocked = 'blocked',
}

/** One app's rollup row for a tenant, as stored. Timestamps are epoch ms. */
export interface AppStats {
  tenantId: string;
  appDomain: string;
  eventCount: number;
  inputCount: number;
  fileCount: number;
  userCount: number;
  firstSeen: number;
  lastSeen: number;
  verdict: Verdict;
  verdictUpdatedAt: number | null;
  /** Events timestamped after the app was blocked (0 unless blocked). */
  violationCount: number;
  violationLastSeen: number | null;
}

export interface AppUserStats {
  user: string;
  eventCount: number;
  lastSeen: number;
}

export interface DailyCount {
  /** YYYY-MM-DD, UTC. */
  day: string;
  eventCount: number;
}
