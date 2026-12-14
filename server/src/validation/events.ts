import { forEach, isArray, isPlainObject, isUndefined, join, map, replace, size, take, toLower, trim } from 'lodash-es';
import { z } from 'zod';
import { ContentType, Direction, type DiscoveryEvent } from '../domain/events.js';
import { appError } from '../errors/index.js';

/** Max events per POST. Bigger batches should be split by the sender. */
export const MAX_BATCH_SIZE = 1000;
/** Tolerated clock drift for timestamps slightly in the future. */
export const MAX_CLOCK_SKEW_MS = 5 * 60 * 1000;
/** Events older than this are rejected (beyond any retention we report on). */
export const MAX_EVENT_AGE_MS = 365 * 24 * 60 * 60 * 1000;
/** Cap on per-event errors echoed back, so a bad batch can't produce a huge response. */
const MAX_REPORTED_ERRORS = 20;

const HOSTNAME = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
const EVENT_ID = /^[A-Za-z0-9._:-]{1,128}$/;

const normalized = z.string().transform((value): string => toLower(trim(value)));

/** "https://WWW.ChatGPT.com." is not accepted; "WWW.ChatGPT.com." becomes "chatgpt.com". */
const appDomain = normalized
  .transform((value) => replace(replace(value, /\.$/, ''), /^www\./, ''))
  .pipe(z.string().regex(HOSTNAME, 'must be a bare hostname such as "chatgpt.com"'));

/** Wire format of one event (snake_case, as the extension sends it). Unknown fields are ignored. */
export const rawEventSchema = z.object({
  event_id: z.string().transform((value) => trim(value)).pipe(z.string().regex(EVENT_ID, 'must be 1-128 chars of [A-Za-z0-9._:-]')),
  tenant_id: normalized.optional(),
  user: normalized.pipe(z.string().min(1, 'must not be empty').max(320)),
  app_domain: appDomain,
  timestamp: z.iso.datetime({ offset: true, message: 'must be an ISO-8601 date-time with timezone' }),
  direction: normalized.pipe(z.enum(Direction)),
  content_type: normalized.pipe(z.enum(ContentType)),
});

export interface EventIssue {
  index: number;
  path: string;
  message: string;
}

/** Checks that depend on the request (tenant) or on "now" rather than on shape. */
function contextIssues(
  event: z.infer<typeof rawEventSchema>,
  index: number,
  tenantId: string,
  now: number,
): EventIssue[] {
  const issues: EventIssue[] = [];
  if (!isUndefined(event.tenant_id) && event.tenant_id !== tenantId) {
    issues.push({ index, path: 'tenant_id', message: 'does not match the X-Tenant-Id header' });
  }
  const ts = Date.parse(event.timestamp);
  if (ts > now + MAX_CLOCK_SKEW_MS) {
    issues.push({ index, path: 'timestamp', message: 'is in the future' });
  } else if (ts < now - MAX_EVENT_AGE_MS) {
    issues.push({ index, path: 'timestamp', message: 'is older than the 365-day retention window' });
  }
  return issues;
}

/**
 * Validates a POST /events body: one event object or an array of them.
 * All-or-nothing: if any event is invalid the whole batch is rejected with
 * per-event issues, so the sender can fix and resend it (resending is safe:
 * ingest is idempotent on event_id).
 */
export function parseEventBatch(body: unknown, tenantId: string, now: number = Date.now()): DiscoveryEvent[] {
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

  const issues: EventIssue[] = [];
  const events: DiscoveryEvent[] = [];
  forEach(items, (item, index) => {
    const parsed = rawEventSchema.safeParse(item);
    if (!parsed.success) {
      issues.push(
        ...map(parsed.error.issues, (issue) => ({
          index,
          path: join(issue.path, '.') || '(event)',
          message: issue.message,
        })),
      );
      return;
    }
    const extra = contextIssues(parsed.data, index, tenantId, now);
    if (size(extra) > 0) {
      issues.push(...extra);
      return;
    }
    const e = parsed.data;
    events.push({
      eventId: e.event_id,
      tenantId,
      user: e.user,
      appDomain: e.app_domain,
      timestamp: Date.parse(e.timestamp),
      direction: e.direction,
      contentType: e.content_type,
    });
  });

  if (size(issues) > 0) {
    throw appError(400, 'INVALID_EVENTS', `${size(issues)} problem(s) found in the batch; nothing was stored`, {
      details: { issues: take(issues, MAX_REPORTED_ERRORS), totalIssues: size(issues) },
    });
  }
  return events;
}
