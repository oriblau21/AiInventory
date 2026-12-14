import { ceil, filter, find, includes, isEmpty, map, orderBy, range, reverse, size, slice, toLower } from 'lodash-es';
import type { AppStats, Verdict } from '../domain/apps.js';
import { appError } from '../errors/index.js';
import type { Logger } from '../logger/index.js';
import { AppCategory, lookupApp, VendorTier } from '../risk/catalog.js';
import { assessRisk, type RiskAssessment } from '../risk/score.js';
import type { InventoryStore } from '../store/index.js';
import { SortField, SortOrder, type ListAppsQuery } from '../validation/apps.js';

export const TOP_USERS_LIMIT = 10;
export const CHART_DAYS = 30;
const DAY_MS = 86_400_000;

/** One row of the inventory, as the API returns it. */
export interface AppSummary {
  domain: string;
  name: string;
  vendor: string | null;
  category: AppCategory;
  vendorTier: VendorTier;
  events: number;
  users: number;
  inputEvents: number;
  fileEvents: number;
  firstSeen: string;
  lastSeen: string;
  verdict: Verdict;
  verdictUpdatedAt: string | null;
  risk: RiskAssessment;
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

export function toSummary(app: AppStats, risk: RiskAssessment): AppSummary {
  const entry = lookupApp(app.appDomain);
  return {
    domain: app.appDomain,
    name: entry?.name ?? app.appDomain,
    vendor: entry?.vendor ?? null,
    category: entry?.category ?? AppCategory.Unknown,
    vendorTier: entry?.tier ?? VendorTier.Unknown,
    events: app.eventCount,
    users: app.userCount,
    inputEvents: app.inputCount,
    fileEvents: app.fileCount,
    firstSeen: iso(app.firstSeen),
    lastSeen: iso(app.lastSeen),
    verdict: app.verdict,
    verdictUpdatedAt: app.verdictUpdatedAt === null ? null : iso(app.verdictUpdatedAt),
    risk,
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
 * Inventory read model. Risk depends on "now" and on tenant-wide reach, so
 * it is computed per request over the per-app rollups (one row per app, not
 * per event), then filtered, sorted and paginated in memory.
 */
export function createInventoryService(
  store: InventoryStore,
  log: Logger,
  clock: () => number = Date.now,
): InventoryService {
  const summarize = async (tenantId: string, apps: AppStats[]): Promise<AppSummary[]> => {
    const ctx = { tenantUsers: await store.countTenantUsers(tenantId), now: clock() };
    return map(apps, (app) => toSummary(app, assessRisk(app, ctx)));
  };

  return {
    async listApps(tenantId, query) {
      const all = await summarize(tenantId, await store.listApps(tenantId));
      const matching = filter(
        all,
        (app) =>
          (isEmpty(query.verdict) || includes(query.verdict, app.verdict)) &&
          (isEmpty(query.risk) || includes(query.risk, app.risk.level)) &&
          (query.search === '' ||
            includes(app.domain, query.search) ||
            includes(toLower(app.name), query.search) ||
            includes(toLower(app.vendor ?? ''), query.search)),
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
      const app = await store.getApp(tenantId, domain);
      if (app === null) throw appError(404, 'NOT_FOUND', `No usage of ${domain} found for this tenant`);
      const now = clock();
      const [summary] = await summarize(tenantId, [app]);
      const [users, daily] = await Promise.all([
        store.topUsers(tenantId, domain, TOP_USERS_LIMIT),
        store.dailyCounts(tenantId, domain, utcDay(now - (CHART_DAYS - 1) * DAY_MS)),
      ]);
      return {
        ...(summary as AppSummary),
        topUsers: map(users, (u) => ({ user: u.user, events: u.eventCount, lastSeen: iso(u.lastSeen) })),
        daily: fillDays(daily, now),
      };
    },

    async setVerdict(tenantId, domain, verdict) {
      const updated = await store.setVerdict(tenantId, domain, verdict, clock());
      if (updated === null) throw appError(404, 'NOT_FOUND', `No usage of ${domain} found for this tenant`);
      log.info({ tenantId, domain, verdict, event: 'verdict_changed' }, 'verdict set');
      const [summary] = await summarize(tenantId, [updated]);
      return summary as AppSummary;
    },
  };
}
