import {
  compact,
  flatMap,
  get,
  isArray,
  isString,
  isUndefined,
  join,
  map,
  split,
  toLower,
  trim,
  uniq,
  values,
} from 'lodash-es';
import { z } from 'zod';
import { Verdict } from '../domain/apps.js';
import { appError } from '../errors/index.js';
import { RiskLevel } from '../risk/score.js';
import { appDomainSchema } from './events.js';

export const MAX_PAGE_SIZE = 100;
export const DEFAULT_PAGE_SIZE = 25;

export enum SortField {
  Risk = 'risk',
  Events = 'events',
  Users = 'users',
  LastSeen = 'lastSeen',
  FirstSeen = 'firstSeen',
  Domain = 'domain',
}

export enum SortOrder {
  Asc = 'asc',
  Desc = 'desc',
}

/**
 * "a,b" or ?x=a&x=b (Express gives an array) → ["a", "b"], lower-cased,
 * blanks and repeats dropped. An all-blank value means "no filter".
 */
const multiValue = <T extends string>(allowed: z.ZodType<T, string>) =>
  z
    .union([z.string(), z.array(z.string())])
    .optional()
    .transform((raw) => {
      if (isUndefined(raw)) return [];
      const parts = flatMap(isArray(raw) ? raw : [raw], (value) => split(value, ','));
      return uniq(compact(map(parts, (part): string => toLower(trim(part)))));
    })
    .pipe(z.array(allowed));

const intParam = (min: number, max: number, fallback: number) =>
  z
    .string()
    .optional()
    .transform((raw) => (isUndefined(raw) || trim(raw) === '' ? String(fallback) : trim(raw)))
    .pipe(z.string().regex(/^\d+$/, 'must be a whole number'))
    .transform(Number)
    .pipe(z.number().int().min(min).max(max));

export const listAppsQuerySchema = z.object({
  verdict: multiValue(z.enum(Verdict)),
  risk: multiValue(z.enum(RiskLevel)),
  search: z
    .string()
    .optional()
    .transform((raw): string => (isString(raw) ? toLower(trim(raw)) : ''))
    .pipe(z.string().max(200)),
  sort: z
    .string()
    .optional()
    .transform((raw) => (isUndefined(raw) || trim(raw) === '' ? SortField.Risk : trim(raw)))
    .pipe(z.enum(SortField)),
  order: z
    .string()
    .optional()
    .transform((raw): string | undefined => (isUndefined(raw) || trim(raw) === '' ? undefined : toLower(trim(raw))))
    .pipe(z.enum(SortOrder).optional()),
  /** "true": only blocked apps used after the block; "false": only the rest; empty: no filter. */
  violation: z
    .string()
    .optional()
    .transform((raw): string | undefined => (isUndefined(raw) || trim(raw) === '' ? undefined : toLower(trim(raw))))
    .pipe(z.enum(['true', 'false']).optional())
    .transform((value) => (isUndefined(value) ? undefined : value === 'true')),
  page: intParam(1, 1_000_000, 1),
  pageSize: intParam(1, MAX_PAGE_SIZE, DEFAULT_PAGE_SIZE),
});

export type ListAppsQuery = z.infer<typeof listAppsQuerySchema>;

/** Parses GET /apps query params. Unknown params are ignored; bad values are a 400. */
export function parseListAppsQuery(query: unknown): ListAppsQuery {
  const parsed = listAppsQuerySchema.safeParse(query);
  if (!parsed.success) {
    throw appError(400, 'INVALID_QUERY', 'Invalid query parameters', {
      details: map(parsed.error.issues, (issue) => ({ path: join(issue.path, '.'), message: issue.message })),
    });
  }
  return parsed.data;
}

/** Normalizes the :domain path param the same way ingest normalizes app_domain. */
export function parseDomainParam(raw: unknown): string {
  const parsed = appDomainSchema.safeParse(raw);
  if (!parsed.success) throw appError(400, 'INVALID_DOMAIN', 'The app domain is not a valid hostname');
  return parsed.data;
}

/**
 * PATCH body: { verdict }. A missing, empty or non-string verdict is a
 * malformed request (400); a well-formed but unknown value is 422.
 */
export function parseVerdictBody(body: unknown): Verdict {
  const raw: unknown = get(body, 'verdict');
  if (!isString(raw) || trim(raw) === '') {
    throw appError(400, 'VALIDATION_ERROR', 'Body must be JSON like { "verdict": "allowed" }', {
      details: [{ path: 'verdict', message: 'is required' }],
    });
  }
  const parsed = z.enum(Verdict).safeParse(toLower(trim(raw)));
  if (!parsed.success) {
    throw appError(422, 'INVALID_VERDICT', `Unknown verdict "${trim(raw)}"`, {
      details: { allowed: values(Verdict) },
    });
  }
  return parsed.data;
}
