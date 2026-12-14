import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { filter, map, range } from 'lodash-es';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { App } from '../src/App';
import { appDetailSchema, type AppDetail, type AppSummary, type Verdict } from '../src/api/apps';
import { log } from '../src/logger';

const summary = (domain: string, verdict: Verdict, overrides: Partial<AppSummary> = {}): AppSummary => ({
  domain,
  events: 489,
  users: 112,
  inputEvents: 252,
  fileEvents: 52,
  firstSeen: '2026-09-15T12:31:00.000Z',
  lastSeen: '2026-12-14T12:48:00.000Z',
  verdict,
  verdictUpdatedAt: null,
  violation: null,
  risk:
    verdict === 'allowed'
      ? { score: 0, level: 'low', inputEvents: 252, knownVendor: true, reason: 'Allowed by your team.', steps: [] }
      : {
          score: 97,
          level: 'high',
          inputEvents: 252,
          knownVendor: true,
          reason: '252 events sent data to this app',
          steps: [
            {
              id: 'exposure',
              applied: true,
              score: 97,
              detail: '252 events sent data to this app: exposure 97 of 100',
            },
            {
              id: 'catalogFloor',
              applied: false,
              score: 97,
              detail: 'Claude by Anthropic is in the catalog: no change',
            },
            { id: 'allowedOverride', applied: false, score: 97, detail: 'Verdict is unreviewed: no change' },
          ],
        },
  ...overrides,
});

const detail = (domain: string, verdict: Verdict, overrides: Partial<AppSummary> = {}): AppDetail => ({
  ...summary(domain, verdict, overrides),
  topUsers: [
    { user: 'alice@acme.com', events: 29, lastSeen: '2026-12-14T12:48:00.000Z' },
    { user: 'frank@acme.com', events: 22, lastSeen: '2026-12-14T12:48:00.000Z' },
  ],
  daily: map(range(30), (i) => ({ day: `2026-11-${String(i + 1).padStart(2, '0')}`, events: i === 29 ? 5 : 1 })),
});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

interface Options {
  domain?: string;
  overrides?: Partial<AppSummary>;
  patchStatus?: number;
  detailStatus?: number;
}

/** A tiny in-memory server: one app whose verdict PATCH really changes. */
function stubServer({
  domain = 'claude.ai',
  overrides = {},
  patchStatus = 200,
  detailStatus = 200,
}: Options = {}): Mock {
  let verdict: Verdict = 'unreviewed';
  const fetchMock = vi.fn((input: string, init?: RequestInit) => {
    const url = new URL(input, 'http://localhost');
    const method = init?.method ?? 'GET';
    if (url.pathname === '/api/tenants') return Promise.resolve(json({ tenants: ['acme-corp'] }));
    if (url.pathname === '/api/health') return Promise.resolve(json({ status: 'ok', uptimeSeconds: 1, timestamp: '' }));
    if (url.pathname === '/api/apps')
      return Promise.resolve(
        json({ items: [summary(domain, verdict, overrides)], page: 1, pageSize: 25, total: 1, totalPages: 1 }),
      );
    if (method === 'PATCH') {
      if (patchStatus !== 200)
        return Promise.resolve(
          json({ error: { code: 'SERVICE_UNAVAILABLE', message: 'Database is busy', requestId: 'r1' } }, patchStatus),
        );
      verdict = (JSON.parse(init?.body as string) as { verdict: Verdict }).verdict;
      return Promise.resolve(json(summary(domain, verdict, overrides)));
    }
    if (detailStatus !== 200)
      return Promise.resolve(
        json({ error: { code: 'NOT_FOUND', message: 'No usage found', requestId: 'r2' } }, detailStatus),
      );
    return Promise.resolve(json(detail(domain, verdict, overrides)));
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const calls = (fetchMock: Mock, method: string, path: string) =>
  filter(
    fetchMock.mock.calls,
    ([input, init]) =>
      new URL(String(input), 'http://localhost').pathname === path &&
      ((init as RequestInit)?.method ?? 'GET') === method,
  );

function renderApp(): void {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  render(<App />, { wrapper });
}

async function openDetail(domain = 'claude.ai'): Promise<HTMLElement> {
  fireEvent.click(await screen.findByRole('button', { name: domain }));
  const dialog = await screen.findByRole('dialog', { name: `Details for ${domain}` });
  await within(dialog).findByText('Top users');
  return dialog;
}

class NoopResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

beforeEach(() => {
  window.localStorage.clear();
  vi.stubGlobal('ResizeObserver', NoopResizeObserver);
  vi.spyOn(log, 'info').mockImplementation(() => undefined);
  vi.spyOn(log, 'warn').mockImplementation(() => undefined);
  vi.spyOn(log, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('app detail panel', () => {
  it('opens from the table and shows aggregates, risk, chart total and top users', async () => {
    stubServer();
    renderApp();
    const dialog = within(await openDetail());
    expect(dialog.getByText('489')).toBeTruthy();
    expect(dialog.getByText('112')).toBeTruthy();
    expect(dialog.getByText('High · 97')).toBeTruthy();
    expect(dialog.getByText('Events per day, last 30 days')).toBeTruthy();
    expect(dialog.getByText('· 34 total')).toBeTruthy(); // 29 days × 1 + 5
    const users = dialog.getAllByRole('row');
    expect(users).toHaveLength(3);
    expect(within(users[1] as HTMLElement).getByText('alice@acme.com')).toBeTruthy();
    expect(within(users[1] as HTMLElement).getByText('29')).toBeTruthy();
  });

  it('explains the score step by step, dimming rules that did not apply', async () => {
    stubServer();
    renderApp();
    const dialog = within(await openDetail());
    expect(dialog.getByRole('heading', { name: /Why this score/ })).toBeTruthy();
    const steps = dialog.getAllByRole('listitem');
    expect(map(steps, (step) => step.querySelector('.risk-step-title')?.textContent)).toEqual([
      'Data sent',
      'Known vendor',
      'Your verdict',
    ]);
    expect(
      within(steps[0] as HTMLElement).getByText('252 events sent data to this app: exposure 97 of 100'),
    ).toBeTruthy();
    expect(within(steps[0] as HTMLElement).getByLabelText('Score after this step: 97')).toBeTruthy();
    expect(steps[0]?.className).not.toContain('skipped');
    expect(steps[1]?.className).toContain('risk-step-skipped');
    expect(steps[2]?.className).toContain('risk-step-skipped');
  });

  it('warns in the panel when a blocked app was used after the block', async () => {
    stubServer({
      overrides: {
        violation: { events: 2, blockedAt: '2026-12-14T10:00:00.000Z', lastSeen: '2026-12-14T12:00:00.000Z' },
      },
    });
    renderApp();
    const dialog = within(await openDetail());
    const notice = dialog.getByRole('status');
    expect(notice.textContent).toMatch(/^Used after block\. 2 events since it was blocked on .+; last at .+\.$/);
  });

  it('shows no violation notice otherwise', async () => {
    stubServer();
    renderApp();
    const dialog = within(await openDetail());
    expect(dialog.queryByRole('status')).toBeNull();
  });

  it('encodes the domain in the detail URL and sends the tenant header', async () => {
    const fetchMock = stubServer();
    renderApp();
    await openDetail();
    const [call] = calls(fetchMock, 'GET', '/api/apps/claude.ai');
    expect(call).toBeDefined();
    expect(new Headers((call?.[1] as RequestInit).headers).get('X-Tenant-Id')).toBe('acme-corp');
  });

  it('tags an unknown vendor in the panel', async () => {
    stubServer({
      domain: 'nova-ai-chat.xyz',
      overrides: {
        risk: { score: 34, level: 'medium', inputEvents: 1, knownVendor: false, reason: 'Unknown vendor', steps: [] },
      },
    });
    renderApp();
    const dialog = within(await openDetail('nova-ai-chat.xyz'));
    expect(dialog.getByText('Unknown vendor', { selector: '.tag' })).toBeTruthy();
  });

  it('allows an app: PATCHes the verdict, then refreshes the panel and the table', async () => {
    const fetchMock = stubServer();
    renderApp();
    const dialog = within(await openDetail());
    expect(dialog.getByRole<HTMLButtonElement>('button', { name: 'Mark unreviewed' }).disabled).toBe(true);
    fireEvent.click(dialog.getByRole('button', { name: 'Allow' }));
    expect(await dialog.findByText('Low · 0')).toBeTruthy();
    expect(dialog.getByText('Allowed', { selector: '.badge' })).toBeTruthy();
    expect(dialog.getByRole<HTMLButtonElement>('button', { name: 'Allow' }).disabled).toBe(true);
    const [patch] = calls(fetchMock, 'PATCH', '/api/apps/claude.ai');
    expect(JSON.parse((patch?.[1] as RequestInit).body as string)).toEqual({ verdict: 'allowed' });
    const inventory = document.querySelector('table.inventory') as HTMLElement;
    await waitFor(() => expect(within(inventory).getByText('Allowed')).toBeTruthy());
  });

  it('shows why a verdict could not be saved and keeps the old one', async () => {
    stubServer({ patchStatus: 503 });
    renderApp();
    const dialog = within(await openDetail());
    fireEvent.click(dialog.getByRole('button', { name: 'Block' }));
    expect(await dialog.findByText("Couldn't save the verdict: Database is busy")).toBeTruthy();
    expect(dialog.getByText('Unreviewed', { selector: '.badge' })).toBeTruthy();
  });

  it('shows an error with retry when the app cannot be loaded', async () => {
    stubServer({ detailStatus: 404 });
    renderApp();
    fireEvent.click(await screen.findByRole('button', { name: 'claude.ai' }));
    const alert = await within(await screen.findByRole('dialog')).findByRole('alert');
    expect(within(alert).getByText("Couldn't load this app")).toBeTruthy();
    expect(within(alert).getByText('No usage found')).toBeTruthy();
  });

  it.each([
    ['the close button', () => fireEvent.click(screen.getByRole('button', { name: 'Close' }))],
    ['Escape', () => fireEvent.keyDown(window, { key: 'Escape' })],
    ['a click outside the panel', () => fireEvent.click(document.querySelector('.panel-backdrop') as Element)],
  ])('closes with %s', async (_name, close) => {
    stubServer();
    renderApp();
    await openDetail();
    close();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('moves focus into the panel, keeps Tab inside it, and returns focus on close', async () => {
    stubServer();
    renderApp();
    const opener = await screen.findByRole('button', { name: 'claude.ai' });
    opener.focus();
    fireEvent.click(opener);
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText('Top users');
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
    // Shift+Tab from the first focusable element wraps to the last one, inside the panel.
    const close = within(dialog).getByRole('button', { name: 'Close' });
    close.focus();
    await userEvent.tab({ shift: true });
    expect(dialog.contains(document.activeElement)).toBe(true);
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });

  it('stays open when clicking inside the panel', async () => {
    stubServer();
    renderApp();
    const dialog = await openDetail();
    fireEvent.click(within(dialog).getByText('Top users'));
    expect(screen.getByRole('dialog')).toBeTruthy();
  });
});

describe('appDetailSchema', () => {
  it('accepts the server shape and rejects a negative daily count', () => {
    const body = detail('claude.ai', 'unreviewed');
    expect(appDetailSchema.safeParse(body).success).toBe(true);
    expect(appDetailSchema.safeParse({ ...body, daily: [{ day: '2026-12-01', events: -1 }] }).success).toBe(false);
  });
});
