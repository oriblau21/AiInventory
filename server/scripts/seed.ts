/**
 * Loads seed events by POSTing them to the running API, the same path the
 * browser extension uses, so seeding exercises validation, dedupe and
 * rollups for real.
 *
 *   pnpm seed                         # data/events.json -> http://localhost:$PORT
 *   pnpm seed -- --file x.json --url http://host:4000 --batch 500
 */
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { chunk, get, groupBy, isArray, isString, keys, size, sumBy, toNumber, without } from 'lodash-es';
import { loadConfig } from '../src/config/index.js';
import { createLoggerFromConfig } from '../src/logger/index.js';
import type { IngestResponse } from '../src/controllers/eventsController.js';
import { MAX_BATCH_SIZE } from '../src/validation/events.js';

const config = loadConfig();
const log = createLoggerFromConfig(config).child({ component: 'seed' });

const { values } = parseArgs({
  // pnpm passes a literal "--" through (`pnpm seed -- --file x`); drop it.
  args: without(process.argv.slice(2), '--'),
  options: {
    file: { type: 'string', default: 'data/events.json' },
    url: { type: 'string', default: `http://localhost:${config.PORT}` },
    batch: { type: 'string', default: '500' },
  },
});

async function postBatch(url: string, tenantId: string, events: unknown[]): Promise<IngestResponse> {
  const response = await fetch(`${url}/events`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Tenant-Id': tenantId },
    body: JSON.stringify(events),
  });
  const body: unknown = await response.json().catch(() => undefined);
  if (!response.ok) {
    throw new Error(`POST /events failed (${response.status}): ${JSON.stringify(body)}`);
  }
  return body as IngestResponse;
}

async function main(): Promise<void> {
  const file = values.file;
  const url = values.url;
  const batchSize = Math.min(toNumber(values.batch) || 500, MAX_BATCH_SIZE);

  log.info({ file, url, batchSize }, 'seeding started');
  const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
  if (!isArray(parsed)) throw new Error(`${file} must contain a JSON array of events`);

  const byTenant = groupBy(parsed, (event) => {
    const tenant: unknown = get(event, 'tenant_id');
    return isString(tenant) ? tenant : '(missing)';
  });

  const results: IngestResponse[] = [];
  for (const tenantId of keys(byTenant)) {
    const batches = chunk(byTenant[tenantId] ?? [], batchSize);
    for (const batch of batches) {
      results.push(await postBatch(url, tenantId, batch));
    }
    log.info({ tenantId, events: size(byTenant[tenantId]), batches: size(batches) }, 'tenant seeded');
  }

  log.info(
    {
      received: sumBy(results, 'received'),
      accepted: sumBy(results, 'accepted'),
      duplicates: sumBy(results, 'duplicates'),
      rejected: sumBy(results, 'rejected'),
      tenants: size(keys(byTenant)),
    },
    'seeding finished',
  );
}

main().catch((error: unknown) => {
  log.error({ err: error }, 'seeding failed');
  log.flush(() => process.exit(1));
});
