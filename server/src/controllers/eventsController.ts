import type { RequestHandler } from 'express';
import { isEmpty, map, size, take } from 'lodash-es';
import { appError } from '../errors/index.js';
import type { InventoryStore } from '../store/index.js';
import { parseEventBatch, type RejectedEvent } from '../validation/events.js';

/** Response of POST /events. received = accepted + duplicates + rejected. */
export interface IngestResponse {
  received: number;
  accepted: number;
  duplicates: number;
  rejected: number;
  errors: RejectedEvent[];
}

export interface EventsController {
  ingest: RequestHandler;
}

export function createEventsController(store: InventoryStore): EventsController {
  return {
    /**
     * Ingest discovery events. Idempotent on event_id per tenant.
     * 200 when at least one event was valid (stored or duplicate), with any
     * rejected events listed in `errors`; 400 when every event was invalid.
     */
    ingest: async (req, res) => {
      const { tenantId, log } = res.locals;
      const batch = parseEventBatch(req.body, tenantId);

      if (!isEmpty(batch.rejected)) {
        log.warn(
          { rejected: size(batch.rejected), received: batch.received, sample: take(map(batch.rejected, 'issues'), 3) },
          'events rejected by validation',
        );
      }
      if (isEmpty(batch.valid)) {
        throw appError(400, 'INVALID_EVENTS', 'No valid events in the batch; nothing was stored', {
          details: { rejected: batch.rejected },
        });
      }

      log.info({ batchSize: size(batch.valid) }, 'ingesting events');
      const result = await store.ingestEvents(batch.valid);
      const body: IngestResponse = {
        received: batch.received,
        accepted: result.accepted,
        duplicates: result.duplicates,
        rejected: size(batch.rejected),
        errors: batch.rejected,
      };
      res.status(200).json(body);
    },
  };
}
