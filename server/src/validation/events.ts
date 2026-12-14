import {
  forEach,
  get,
  isArray,
  isEmpty,
  isPlainObject,
  isString,
  isUndefined,
  join,
  map,
  replace,
  size,
  toLower,
  trim,
  truncate,
} from 'lodash-es';
import { z } from 'zod';
import { ContentType, Direction, type DiscoveryEvent } from '../domain/events.js';
import { appError } from '../errors/index.js';

/** Max events per POST. Bigger batches should be split by the sender. */
export const MAX_BATCH_SIZE = 1000;
/** Tolerated clock drift for timestamps slightly in the future. */
export const MAX_CLOCK_SKEW_MS = 5 * 60 * 1000;
/** Events older than this are rejected (beyond any retention we report on). */
export const MAX_EVENT_AGE_MS = 365 * 24 * 60 * 60 * 1000;

const HOSTNAME = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
const EVENT_ID = /^[A-Za-z0-9._:-]{1,128}$/;

const normalized = z.string().transform((value): string => toLower(trim(value)));

/** "https://WWW.ChatGPT.com." is not accepted; "WWW.ChatGPT.com." becomes "chatgpt.com". */
export const appDomainSchema = normalized
  .transform((value) => replace(replace(value, /\.$/, ''), /^www\./, ''))
  .pipe(z.string().regex(HOSTNAME, 'must be a bare hostname such as "chatgpt.com"'));

/** Wire format of one event (snake_case, as the extension sends it). Unknown fields are ignored. */
export const rawEventSchema = z.object({
  event_id: z
    .string()
    .transform((value) => trim(value))
    .pipe(z.string().regex(EVENT_ID, 'must be 1-128 chars of [A-Za-z0-9._:-]')),
  tenant_id: normalized.optional(),
  user: normalized.pipe(z.string().min(1, 'must not be empty').max(320)),
  app_domain: appDomainSchema,
  timestamp: z.iso.datetime({ offset: true, message: 'must be an ISO-8601 date-time with timezone' }),
  direction: normalized.pipe(z.enum(Direction)),
  content_type: normalized.pipe(z.enum(ContentType)),
});

export interface EventIssue {
  path: string;
  message: string;
}

/** One event that was not stored, and why. */
export interface RejectedEvent {
  index: number;
  /** Echoed back when readable, so the sender can match it without the index. */
  eventId?: string;
  issues: EventIssue[];
}

export interface ParsedBatch {
  /** Number of items in the request. */
  received: number;
  valid: DiscoveryEvent[];
  rejected: RejectedEvent[];
}

/** Checks that depend on the request (tenant) or on "now" rather than on shape. */
function contextIssues(event: z.infer<typeof rawEventSchema>, tenantId: string, now: number): EventIssue[] {
  const issues: EventIssue[] = [];
  if (!isUndefined(event.tenant_id) && event.tenant_id !== tenantId) {
    issues.push({ path: 'tenant_id', message: 'does not match the X-Tenant-Id header' });
  }
  const ts = Date.parse(event.timestamp);
  if (ts > now + MAX_CLOCK_SKEW_MS) {
    issues.push({ path: 'timestamp', message: 'is in the future' });
  } else if (ts < now - MAX_EVENT_AGE_MS) {
    issues.push({ path: 'timestamp', message: 'is older than the 365-day retention window' });
  }
  return issues;
}

const readableEventId = (item: unknown): string | undefined => {
  const id: unknown = get(item, 'event_id');
  return isString(id) && !isEmpty(id) ? truncate(id, { length: 128 }) : undefined;
};

/**
 * Validates a POST /events body: one event object or an array of them.
 *
 * Batch-level problems (not JSON, empty, too large) reject the request.
 * Event-level problems reject only that event: valid events are stored and
 * each rejected one is reported with its index and reasons, so one bad
 * event from the extension doesn't drop the rest of the batch.
 */
export function parseEventBatch(body: unknown, tenantId: string, now: number = Date.now()): ParsedBatch {
  if (isUndefined(body)) {
    throw appError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Send events as JSON with Content-Type: application/json');
  }
  if (!isArray(body) && !isPlainObject(body)) {
    throw appError(400, 'INVALID_EVENTS', 'Body must be an event object or an array of events');
  }
  const items: unknown[] = isArray(body) ? body : [body];
  if (size(items) === 0) throw appError(400, 'EMPTY_BATCH', 'The batch contains no events');
  if (size(items) > MAX_BATCH_SIZE) {
    throw appError(413, 'BATCH_TOO_LARGE', `A batch may contain at most ${MAX_BATCH_SIZE} events`, {
      details: { maxBatchSize: MAX_BATCH_SIZE, received: size(items) },
    });
  }

  const valid: DiscoveryEvent[] = [];
  const rejected: RejectedEvent[] = [];
  const reject = (index: number, item: unknown, issues: EventIssue[]): void => {
    const eventId = readableEventId(item);
    rejected.push({ index, ...(isUndefined(eventId) ? {} : { eventId }), issues });
  };

  forEach(items, (item, index) => {
    const parsed = rawEventSchema.safeParse(item);
    if (!parsed.success) {
      reject(
        index,
        item,
        map(parsed.error.issues, (issue) => ({ path: join(issue.path, '.') || '(event)', message: issue.message })),
      );
      return;
    }
    const extra = contextIssues(parsed.data, tenantId, now);
    if (size(extra) > 0) {
      reject(index, item, extra);
      return;
    }
    const e = parsed.data;
    valid.push({
      eventId: e.event_id,
      tenantId,
      user: e.user,
      appDomain: e.app_domain,
      timestamp: Date.parse(e.timestamp),
      direction: e.direction,
      contentType: e.content_type,
    });
  });

  return { received: size(items), valid, rejected };
}
