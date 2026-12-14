export enum Verdict {
  Unreviewed = 'unreviewed',
  Allowed = 'allowed',
  Blocked = 'blocked',
}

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

  violationCount: number;
  violationLastSeen: number | null;
}

export interface AppUserStats {
  user: string;
  eventCount: number;
  lastSeen: number;
}

export interface DailyCount {
  day: string;
  eventCount: number;
}
