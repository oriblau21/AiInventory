/**
 * Demo for policy violations: posts a few fresh events ("now") for one app,
 * as if people kept using it, then prints the app's violation. Block the app
 * in the UI first; the seed data is all historical, so it can't show one.
 *
 *   pnpm demo:violation -- --domain nova-ai-chat.xyz
 *   pnpm demo:violation -- --tenant initech --domain claude.ai --count 5
 */
import { randomUUID } from 'node:crypto';
import { parseArgs } from 'node:util';
import { isEmpty, isUndefined, map, range, toNumber, without } from 'lodash-es';
import { loadConfig } from '../src/config/index.js';
import { createLoggerFromConfig } from '../src/logger/index.js';

const config = loadConfig();
const log = createLoggerFromConfig(config).child({ component: 'demo-violation' });

const { values } = parseArgs({
  // pnpm passes a literal "--" through (`pnpm seed -- --file x`); drop it.
  args: without(process.argv.slice(2), '--'),
  options: {
    tenant: { type: 'string', default: 'acme-corp' },
    domain: { type: 'string' },
    user: { type: 'string', default: 'demo.user@acme.com' },
    count: { type: 'string', default: '3' },
    url: { type: 'string', default: `http://localhost:${config.PORT}` },
  },
});

async function main(): Promise<void> {
  const { tenant, domain, user, url } = values;
  const count = toNumber(values.count);
  if (isUndefined(domain) || isEmpty(domain)) throw new Error('--domain is required, e.g. --domain nova-ai-chat.xyz');
  if (!Number.isInteger(count) || count < 1 || count > 100) throw new Error('--count must be 1..100');
  const headers = { 'Content-Type': 'application/json', 'X-Tenant-Id': tenant };

  const before = await fetch(`${url}/apps/${encodeURIComponent(domain)}`, { headers });
  if (before.ok) {
    const app = (await before.json()) as { verdict: string };
    if (app.verdict !== 'blocked')
      log.warn({ domain, verdict: app.verdict }, 'app is not blocked: no violation will show');
  }

  const now = Date.now();
  const events = map(range(count), (i) => ({
    event_id: `demo-${randomUUID()}`,
    tenant_id: tenant,
    user,
    app_domain: domain,
    timestamp: new Date(now + i).toISOString(),
    direction: 'input',
    content_type: 'text',
  }));
  const posted = await fetch(`${url}/events`, { method: 'POST', headers, body: JSON.stringify(events) });
  if (!posted.ok) throw new Error(`POST /events failed (${posted.status}): ${await posted.text()}`);
  log.info({ tenant, domain, sent: count }, 'fresh events posted');

  const after = await fetch(`${url}/apps/${encodeURIComponent(domain)}`, { headers });
  const app = (await after.json()) as { verdict: string; violation: unknown };
  log.info({ domain, verdict: app.verdict, violation: app.violation }, 'app after the demo events');
}

main().catch((error: unknown) => {
  log.error({ err: error }, 'demo failed');
  process.exitCode = 1;
});
