// Seed generator provided with the assignment, kept unchanged (so it is excluded
// from our stricter typecheck). Writes events.json to the current directory.
// Run via `pnpm seed:generate`, which writes data/events.json.

import { writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

type Direction = 'input' | 'output';
type ContentType = 'text' | 'file';

interface DiscoveryEvent {
  event_id: string;
  tenant_id: string;
  user: string;
  app_domain: string;
  timestamp: string;
  direction: Direction;
  content_type: ContentType;
}

interface User {
  user: string;
  tenant_id: string;
}

const TENANTS: Record<string, { domain: string; size: number }> = {
  'acme-corp': { domain: 'acme.com', size: 120 },
  'globex-industries': { domain: 'globex.com', size: 55 },
  initech: { domain: 'initech.com', size: 25 },
};

const APP_DOMAINS = [
  'chatgpt.com',
  'claude.ai',
  'gemini.google.com',
  'copilot.microsoft.com',
  'github.copilot',
  'cursor.sh',
  'perplexity.ai',
  'notion.so',
  'grammarly.com',
  'you.com',
  'poe.com',
  'phind.com',
  'v0.dev',
  'bolt.new',
  'lovable.dev',
  'codeium.com',
  'tabnine.com',
  'replit.com',
  'huggingface.co',
  'character.ai',
  'midjourney.com',
  'runwayml.com',
  'synthesia.io',
  'elevenlabs.io',
  'descript.com',
  'otter.ai',
  'fireflies.ai',
  'jasper.ai',
  'copy.ai',
  'quillbot.com',
  'writesonic.com',
  'rytr.me',
  'sudowrite.com',
  'deepl.com',
  'mistral.ai',
  'cohere.com',
  'pi.ai',
  'nova-ai-chat.xyz',
  'free-gpt-unlimited.io',
  'ai-tools-cheap.io',
];

const APP_WEIGHTS = APP_DOMAINS.map((_, i) => 1 / (i + 1));

const FIRST_NAMES = [
  'alice',
  'bob',
  'carol',
  'david',
  'eve',
  'frank',
  'grace',
  'henry',
  'iris',
  'jack',
  'kelly',
  'liam',
  'mia',
  'noah',
  'olivia',
  'peter',
  'quinn',
  'rachel',
  'sam',
  'tina',
  'ursula',
  'victor',
  'wendy',
  'xavier',
  'yara',
  'zoe',
  'adam',
  'beth',
  'carl',
  'dana',
];

const TOTAL_EVENTS = 5000;
const DUPLICATE_RATIO = 0.02;
const TIME_SPAN_DAYS = 90;

function buildUsers(): User[] {
  const users: User[] = [];
  for (const [tenant_id, config] of Object.entries(TENANTS)) {
    for (let i = 0; i < config.size; i++) {
      const name = FIRST_NAMES[i % FIRST_NAMES.length];
      const suffix = Math.floor(i / FIRST_NAMES.length);
      const local = suffix === 0 ? name : `${name}${suffix}`;
      users.push({ user: `${local}@${config.domain}`, tenant_id });
    }
  }
  return users;
}

function pickWeighted<T>(items: T[], weights: number[]): T {
  const total = weights.reduce((a, b) => a + b, 0);
  let r = Math.random() * total;
  for (let i = 0; i < items.length; i++) {
    r -= weights[i];
    if (r <= 0) return items[i];
  }
  return items[items.length - 1];
}

function randomTimestamp(): string {
  const bias = Math.pow(Math.random(), 0.7);
  const offsetMs = bias * TIME_SPAN_DAYS * 86_400_000;
  return new Date(Date.now() - offsetMs).toISOString();
}

function randomDirection(): Direction {
  return Math.random() < 0.6 ? 'input' : 'output';
}

function randomContentType(): ContentType {
  return Math.random() < 0.9 ? 'text' : 'file';
}

function buildEvent(user: User): DiscoveryEvent {
  return {
    event_id: randomUUID(),
    tenant_id: user.tenant_id,
    user: user.user,
    app_domain: pickWeighted(APP_DOMAINS, APP_WEIGHTS),
    timestamp: randomTimestamp(),
    direction: randomDirection(),
    content_type: randomContentType(),
  };
}

function injectDuplicates(events: DiscoveryEvent[]): DiscoveryEvent[] {
  const count = Math.floor(events.length * DUPLICATE_RATIO);
  const duplicates: DiscoveryEvent[] = [];
  for (let i = 0; i < count; i++) {
    const src = events[Math.floor(Math.random() * events.length)];
    duplicates.push({ ...src, timestamp: new Date().toISOString() });
  }
  return [...events, ...duplicates];
}

function shuffle<T>(items: T[]): T[] {
  const shuffled = [...items];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled;
}

function generate(): DiscoveryEvent[] {
  const users = buildUsers();
  const userWeights = users.map((_, i) => 1 / Math.sqrt(i + 1));
  const base: DiscoveryEvent[] = [];
  for (let i = 0; i < TOTAL_EVENTS; i++) {
    base.push(buildEvent(pickWeighted(users, userWeights)));
  }
  return shuffle(injectDuplicates(base));
}

function printStats(events: DiscoveryEvent[]): void {
  const uniqueIds = new Set(events.map((e) => e.event_id));
  const apps = new Set(events.map((e) => e.app_domain));
  const users = new Set(events.map((e) => e.user));
  const tenants = new Set(events.map((e) => e.tenant_id));
  const timestamps = events.map((e) => new Date(e.timestamp).getTime());
  const spanDays = (Math.max(...timestamps) - Math.min(...timestamps)) / 86_400_000;

  console.log(`Generated ${events.length} events → events.json`);
  console.log(`  ${apps.size} apps, ${users.size} users, ${tenants.size} tenants`);
  console.log(`  ${events.length - uniqueIds.size} duplicate event_ids`);
  console.log(`  time span: ${spanDays.toFixed(1)} days`);
}

const events = generate();
writeFileSync('events.json', JSON.stringify(events, null, 2));
printStats(events);
