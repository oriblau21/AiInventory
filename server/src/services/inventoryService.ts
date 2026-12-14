import {
  ceil,
  filter,
  find,
  includes,
  isEmpty,
  isNull,
  isUndefined,
  map,
  orderBy,
  range,
  reverse,
  size,
  slice,
} from 'lodash-es';
import { Verdict, type AppStats } from '../domain/apps.js';
import { appError } from '../errors/index.js';
import type { Logger } from '../logger/index.js';
import { assessTenantRisk, type RiskAssessment } from '../risk/score.js';
import type { InventoryStore } from '../store/index.js';
import { SortField, SortOrder, type ListAppsQuery } from '../validation/apps.js';

export const TOP_USERS_LIMIT = 10;
export const CHART_DAYS = 30;
const DAY_MS = 86_400_000;

/** One row of the inventory, as the API returns it. */
export interface AppSummary {
  domain: string;
  events: number;
  users: number;
  inputEvents: number;
  fileEvents: number;
  firstSeen: string;
  lastSeen: string;
  verdict: Verdict;
  verdictUpdatedAt: string | null;
  risk: RiskAssessment;
  /** Set when the app is blocked but was still used after the block. */
  violation: PolicyViolation | null;
}

/** A blocked app that people kept using after it was blocked. */
export interface PolicyViolation {
  /** Events timestamped after the block. */
  events: number;
  /** When the app was blocked. */
  blockedAt: string;
  /** Latest use after the block. */
  lastSeen: string;
}

export interface AppListResponse {
  items: AppSummary[];
  page: number;
  pageSize: number;
  /** Apps matching the filters (before pagination). */
  total: number;
  totalPages: number;
}

export interface AppDetailResponse extends AppSummary {
  topUsers: Array<{ user: string; events: number; lastSeen: string }>;
  /** Exactly CHART_DAYS entries, oldest first, ending today (UTC); missing days are 0. */
  daily: Array<{ day: string; events: number }>;
}

const iso = (ms: number): string => new Date(ms).toISOString();
const utcDay = (ms: number): string => iso(ms).slice(0, 10);

/** Only a blocked app with use after the block is a violation; anything else is null. */
export function violationOf(app: AppStats): PolicyViolation | null {
  if (app.verdict !== Verdict.Blocked || app.violationCount <= 0) return null;
  if (isNull(app.verdictUpdatedAt) || isNull(app.violationLastSeen)) return null;
  return { events: app.violationCount, blockedAt: iso(app.verdictUpdatedAt), lastSeen: iso(app.violationLastSeen) };
}

export function toSummary(app: AppStats, risk: RiskAssessment): AppSummary {
  return {
    domain: app.appDomain,
    events: app.eventCount,
    users: app.userCount,
    inputEvents: app.inputCount,
    fileEvents: app.fileCount,
    firstSeen: iso(app.firstSeen),
    lastSeen: iso(app.lastSeen),
    verdict: app.verdict,
    verdictUpdatedAt: app.verdictUpdatedAt === null ? null : iso(app.verdictUpdatedAt),
    risk,
    violation: violationOf(app),
  };
}

/** The value each sort field orders by. Ties always fall back to domain for a stable order. */
const SORT_KEYS: Record<SortField, (a: AppSummary) => number | string> = {
  [SortField.Risk]: (a) => a.risk.score,
  [SortField.Events]: (a) => a.events,
  [SortField.Users]: (a) => a.users,
  [SortField.LastSeen]: (a) => a.lastSeen,
  [SortField.FirstSeen]: (a) => a.firstSeen,
  [SortField.Domain]: (a) => a.domain,
};

/** The last CHART_DAYS UTC days ending today, zero-filled. */
export function fillDays(counts: Array<{ day: string; eventCount: number }>, now: number) {
  const days = reverse(map(range(CHART_DAYS), (offset) => utcDay(now - offset * DAY_MS)));
  return map(days, (day) => ({ day, events: find(counts, { day })?.eventCount ?? 0 }));
}

export interface InventoryService {
  listApps(tenantId: string, query: ListAppsQuery): Promise<AppListResponse>;
  getApp(tenantId: string, domain: string): Promise<AppDetailResponse>;
  setVerdict(tenantId: string, domain: string, verdict: Verdict): Promise<AppSummary>;
}

/**
 * Inventory read model. Risk is a percentile across the tenant's apps, so it
 * is computed per request over the per-app rollups (one row per app, not per
 * event), then filtered, sorted and paginated in memory.
 */
export function createInventoryService(
  store: InventoryStore,
  log: Logger,
  clock: () => number = Date.now,
): InventoryService {
  /** Risk is relative to the tenant's other apps, so it is always computed over all of them. */
  const summarizeTenant = async (tenantId: string): Promise<AppSummary[]> => {
    const apps = await store.listApps(tenantId);
    const risk = assessTenantRisk(apps);
    return map(apps, (app) => toSummary(app, risk[app.appDomain] as RiskAssessment));
  };

  const summaryOf = async (tenantId: string, domain: string): Promise<AppSummary> => {
    const summary = find(await summarizeTenant(tenantId), { domain });
    if (isUndefined(summary)) throw appError(404, 'NOT_FOUND', `No usage of ${domain} found for this tenant`);
    return summary;
  };

  return {
    async listApps(tenantId, query) {
      const all = await summarizeTenant(tenantId);
      const matching = filter(
        all,
        (app) =>
          (isEmpty(query.verdict) || includes(query.verdict, app.verdict)) &&
          (isEmpty(query.risk) || includes(query.risk, app.risk.level)) &&
          (query.search === '' || includes(app.domain, query.search)) &&
          (isUndefined(query.violation) || isNull(app.violation) !== query.violation),
      );
      const order = query.order ?? (query.sort === SortField.Domain ? SortOrder.Asc : SortOrder.Desc);
      const sorted = orderBy(matching, [SORT_KEYS[query.sort], 'domain'], [order, SortOrder.Asc]);
      const total = size(sorted);
      const start = (query.page - 1) * query.pageSize;
      log.debug({ tenantId, total, page: query.page }, 'apps listed');
      return {
        items: slice(sorted, start, start + query.pageSize),
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: ceil(total / query.pageSize),
      };
    },

    async getApp(tenantId, domain) {
      const summary = await summaryOf(tenantId, domain);
      const now = clock();
      const [users, daily] = await Promise.all([
        store.topUsers(tenantId, domain, TOP_USERS_LIMIT),
        store.dailyCounts(tenantId, domain, utcDay(now - (CHART_DAYS - 1) * DAY_MS)),
      ]);
      return {
        ...summary,
        topUsers: map(users, (u) => ({ user: u.user, events: u.eventCount, lastSeen: iso(u.lastSeen) })),
        daily: fillDays(daily, now),
      };
    },

    async setVerdict(tenantId, domain, verdict) {
      const updated = await store.setVerdict(tenantId, domain, verdict, clock());
      if (updated === null) throw appError(404, 'NOT_FOUND', `No usage of ${domain} found for this tenant`);
      log.info({ tenantId, domain, verdict, event: 'verdict_changed' }, 'verdict set');
      return summaryOf(tenantId, domain);
    },
  };
}
