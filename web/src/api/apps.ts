import { forEach, isEmpty, join, toString } from 'lodash-es';
import { z } from 'zod';
import { apiRequest } from './client';

/** Mirrors the server's enums. The response schema rejects anything else. */
export const VERDICTS = ['unreviewed', 'allowed', 'blocked'] as const;
export const RISK_LEVELS = ['low', 'medium', 'high'] as const;
export const SORT_FIELDS = ['risk', 'events', 'users', 'lastSeen', 'firstSeen', 'domain'] as const;

export type Verdict = (typeof VERDICTS)[number];
export type RiskLevel = (typeof RISK_LEVELS)[number];
export type SortField = (typeof SORT_FIELDS)[number];
export type SortOrder = 'asc' | 'desc';

export const RISK_STEP_IDS = ['exposure', 'catalogFloor', 'allowedOverride'] as const;

/** One rule's effect on the score, in the order the server applied them. */
export const riskStepSchema = z.object({
  id: z.enum(RISK_STEP_IDS),
  applied: z.boolean(),
  score: z.number().min(0).max(100),
  detail: z.string(),
});
export type RiskStep = z.infer<typeof riskStepSchema>;

export const riskSchema = z.object({
  score: z.number().min(0).max(100),
  level: z.enum(RISK_LEVELS),
  inputEvents: z.number().int().min(0),
  knownVendor: z.boolean(),
  reason: z.string(),
  steps: z.array(riskStepSchema),
});

export const appSummarySchema = z.object({
  domain: z.string(),
  events: z.number().int().min(0),
  users: z.number().int().min(0),
  inputEvents: z.number().int().min(0),
  fileEvents: z.number().int().min(0),
  firstSeen: z.string(),
  lastSeen: z.string(),
  verdict: z.enum(VERDICTS),
  verdictUpdatedAt: z.string().nullable(),
  risk: riskSchema,
  /** Set when the app is blocked but was used after the block. */
  violation: z.object({ events: z.number().int().min(1), blockedAt: z.string(), lastSeen: z.string() }).nullable(),
});
export type AppSummary = z.infer<typeof appSummarySchema>;

export const appListSchema = z.object({
  items: z.array(appSummarySchema),
  page: z.number().int().min(1),
  pageSize: z.number().int().min(1),
  total: z.number().int().min(0),
  totalPages: z.number().int().min(0),
});
export type AppList = z.infer<typeof appListSchema>;

export interface AppListQuery {
  verdict: Verdict[];
  risk: RiskLevel[];
  search: string;
  /** Only blocked apps used after the block. */
  violationsOnly: boolean;
  sort: SortField;
  order: SortOrder;
  page: number;
  pageSize: number;
}

/** Builds the GET /apps query string; empty filters are left out. */
export function toSearchParams(query: AppListQuery): string {
  const params = new URLSearchParams();
  if (!isEmpty(query.verdict)) params.set('verdict', join(query.verdict, ','));
  if (!isEmpty(query.risk)) params.set('risk', join(query.risk, ','));
  if (!isEmpty(query.search)) params.set('search', query.search);
  if (query.violationsOnly) params.set('violation', 'true');
  forEach({ sort: query.sort, order: query.order, page: query.page, pageSize: query.pageSize }, (value, key) =>
    params.set(key, toString(value)),
  );
  return params.toString();
}

export const tenantHeader = (tenant: string): Record<string, string> => ({ 'X-Tenant-Id': tenant });

export const listApps = (tenant: string, query: AppListQuery, signal?: AbortSignal): Promise<AppList> =>
  apiRequest(`/apps?${toSearchParams(query)}`, {
    schema: appListSchema,
    headers: tenantHeader(tenant),
    ...(signal ? { signal } : {}),
  });

export const appDetailSchema = appSummarySchema.extend({
  topUsers: z.array(z.object({ user: z.string(), events: z.number().int().min(0), lastSeen: z.string() })),
  /** Exactly 30 UTC days ending today, oldest first; missing days are 0. */
  daily: z.array(z.object({ day: z.string(), events: z.number().int().min(0) })),
});
export type AppDetail = z.infer<typeof appDetailSchema>;

const appPath = (domain: string): string => `/apps/${encodeURIComponent(domain)}`;

export const getApp = (tenant: string, domain: string, signal?: AbortSignal): Promise<AppDetail> =>
  apiRequest(appPath(domain), {
    schema: appDetailSchema,
    headers: tenantHeader(tenant),
    ...(signal ? { signal } : {}),
  });

export const setVerdict = (tenant: string, domain: string, verdict: Verdict): Promise<AppSummary> =>
  apiRequest(appPath(domain), {
    method: 'PATCH',
    body: { verdict },
    schema: appSummarySchema,
    headers: tenantHeader(tenant),
  });
