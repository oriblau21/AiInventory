import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { map, times } from 'lodash-es';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { App } from '../src/App';
import type { AppSummary } from '../src/api/apps';
import { log } from '../src/logger';

const summary = (domain: string, overrides: Partial<AppSummary> = {}): AppSummary => ({
  domain,
  events: 10,
  users: 3,
  inputEvents: 4,
  fileEvents: 1,
  firstSeen: '2026-12-01T10:00:00.000Z',
  lastSeen: '2026-12-10T10:00:00.000Z',
  verdict: 'unreviewed',
  verdictUpdatedAt: null,
  violation: null,
  risk: {
    score: 80,
    level: 'high',
    inputEvents: 4,
    knownVendor: true,
    reason: '4 events sent data to this app',
    steps: [],
  },
  ...overrides,
});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

interface FakeServer {
  tenants?: string[];
  apps?: (url: URL, tenant: string | null) => Response;
}

/** Answers /api/tenants, /api/apps and /api/health like the server would. */
function stubServer({ tenants = ['acme-corp', 'initech'], apps }: FakeServer = {}): Mock {
  const fetchMock = vi.fn((input: string, init?: RequestInit) => {
    const url = new URL(input, 'http://localhost');
    const tenant = new Headers(init?.headers).get('X-Tenant-Id');
    if (url.pathname === '/api/tenants') return Promise.resolve(json({ tenants }));
    if (url.pathname === '/api/health') return Promise.resolve(json({ status: 'ok', uptimeSeconds: 1, timestamp: '' }));
    if (url.pathname === '/api/apps' && apps) return Promise.resolve(apps(url, tenant));
    const items = [summary(`${tenant}-app.com`)];
    return Promise.resolve(json({ items, page: 1, pageSize: 25, total: 1, totalPages: 1 }));
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const appsCalls = (fetchMock: Mock): URL[] =>
  map(
    fetchMock.mock.calls.filter(([input]) => String(input).startsWith('/api/apps')),
    ([input]) => new URL(String(input), 'http://localhost'),
  );

function renderApp(): void {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  render(<App />, { wrapper });
}

beforeEach(() => {
  window.localStorage.clear();
  vi.spyOn(log, 'info').mockImplementation(() => undefined);
  vi.spyOn(log, 'warn').mockImplementation(() => undefined);
  vi.spyOn(log, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('inventory page', () => {
  it('shows one row per app with risk, verdict and counts for the first tenant', async () => {
    stubServer({
      apps: () =>
        json({
          items: [
            summary('chatgpt.com'),
            summary('nova-ai-chat.xyz', {
              verdict: 'blocked',
              risk: {
                score: 34,
                level: 'medium',
                inputEvents: 1,
                knownVendor: false,
                reason: 'Unknown vendor',
                steps: [],
              },
            }),
          ],
          page: 1,
          pageSize: 25,
          total: 2,
          totalPages: 1,
        }),
    });
    renderApp();
    const rows = await screen.findAllByRole('row');
    expect(rows).toHaveLength(3); // header + 2
    const nova = within(rows[2] as HTMLElement);
    expect(nova.getByText('nova-ai-chat.xyz')).toBeTruthy();
    expect(nova.getByText('Unknown vendor')).toBeTruthy();
    expect(nova.getByText('Medium · 34').getAttribute('title')).toBe('Unknown vendor');
    expect(nova.getByText('Blocked')).toBeTruthy();
    expect(screen.getByText('1–2 of 2 apps')).toBeTruthy();
    expect(screen.getByRole<HTMLSelectElement>('combobox').value).toBe('acme-corp');
  });

  it('sends the tenant header and re-queries when the tenant changes', async () => {
    const fetchMock = stubServer();
    renderApp();
    expect(await screen.findByText('acme-corp-app.com')).toBeTruthy();
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'initech' } });
    expect(await screen.findByText('initech-app.com')).toBeTruthy();
    expect(window.localStorage.getItem('shadow-ai.tenant')).toBe('initech');
    const headers = map(
      fetchMock.mock.calls.filter(([input]) => String(input).startsWith('/api/apps')),
      ([, init]) => new Headers((init as RequestInit).headers).get('X-Tenant-Id'),
    );
    expect(headers).toEqual(expect.arrayContaining(['acme-corp', 'initech']));
  });

  it('falls back to the first tenant when the remembered one no longer exists', async () => {
    window.localStorage.setItem('shadow-ai.tenant', 'gone-corp');
    stubServer();
    renderApp();
    expect(await screen.findByText('acme-corp-app.com')).toBeTruthy();
  });

  it('applies risk and verdict filters and goes back to page 1', async () => {
    const fetchMock = stubServer({
      apps: (url) =>
        json({
          items: [summary('a.com')],
          page: Number(url.searchParams.get('page')),
          pageSize: 25,
          total: 60,
          totalPages: 3,
        }),
    });
    renderApp();
    await screen.findByText('a.com');
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(appsCalls(fetchMock).at(-1)?.searchParams.get('page')).toBe('2'));
    fireEvent.click(screen.getByRole('button', { name: 'High' }));
    fireEvent.click(screen.getByRole('button', { name: 'Blocked' }));
    await waitFor(() => {
      const last = appsCalls(fetchMock).at(-1);
      expect(last?.searchParams.get('risk')).toBe('high');
      expect(last?.searchParams.get('verdict')).toBe('blocked');
      expect(last?.searchParams.get('page')).toBe('1');
    });
    expect(screen.getByRole('button', { name: 'High' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('labels the score column and filter Risk', async () => {
    stubServer();
    renderApp();
    await screen.findByText('acme-corp-app.com');
    expect(screen.getByRole('button', { name: /^Risk/ }).closest('th')?.getAttribute('aria-sort')).toBe('descending');
    expect(screen.getByRole('group', { name: 'Risk' })).toBeTruthy();
  });

  it('tags a blocked app used after the block, and filters to violations only', async () => {
    const fetchMock = stubServer({
      apps: () =>
        json({
          items: [
            summary('nova-ai-chat.xyz', {
              verdict: 'blocked',
              violation: { events: 3, blockedAt: '2026-12-14T10:00:00.000Z', lastSeen: '2026-12-14T12:00:00.000Z' },
            }),
          ],
          page: 1,
          pageSize: 25,
          total: 1,
          totalPages: 1,
        }),
    });
    renderApp();
    expect(await screen.findByText('Used after block · 3')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Used after block' }));
    await waitFor(() => expect(appsCalls(fetchMock).at(-1)?.searchParams.get('violation')).toBe('true'));
    expect(screen.getByRole('button', { name: 'Used after block' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    await waitFor(() => expect(appsCalls(fetchMock).at(-1)?.searchParams.has('violation')).toBe(false));
  });

  it('debounces search: one request after typing stops', async () => {
    const fetchMock = stubServer();
    renderApp();
    await screen.findByText('acme-corp-app.com');
    vi.useFakeTimers();
    const input = screen.getByRole('searchbox');
    for (const value of ['c', 'cl', 'cla']) fireEvent.change(input, { target: { value } });
    await act(() => vi.advanceTimersByTimeAsync(350));
    vi.useRealTimers();
    await waitFor(() => expect(appsCalls(fetchMock).at(-1)?.searchParams.get('search')).toBe('cla'));
    const searches = map(appsCalls(fetchMock), (url) => url.searchParams.get('search'));
    expect(searches).not.toContain('c');
    expect(searches).not.toContain('cl');
  });

  it('sorts by a column header and flips the order on a second click', async () => {
    const fetchMock = stubServer();
    renderApp();
    await screen.findByText('acme-corp-app.com');
    const usersHeader = () => screen.getByRole('button', { name: /^Users/ });
    fireEvent.click(usersHeader());
    await waitFor(() => {
      const last = appsCalls(fetchMock).at(-1);
      expect(last?.searchParams.get('sort')).toBe('users');
      expect(last?.searchParams.get('order')).toBe('desc');
    });
    fireEvent.click(usersHeader());
    await waitFor(() => expect(appsCalls(fetchMock).at(-1)?.searchParams.get('order')).toBe('asc'));
    expect(usersHeader().closest('th')?.getAttribute('aria-sort')).toBe('ascending');
  });

  it('disables Previous on the first page and Next on the last', async () => {
    stubServer({
      apps: (url) => {
        const page = Number(url.searchParams.get('page'));
        return json({ items: [summary(`p${page}.com`)], page, pageSize: 25, total: 30, totalPages: 2 });
      },
    });
    renderApp();
    await screen.findByText('p1.com');
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Previous' }).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await screen.findByText('p2.com');
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Next' }).disabled).toBe(true);
    expect(screen.getByText('26–30 of 30 apps')).toBeTruthy();
  });

  it('tells "no data yet" apart from "no match", and clears filters', async () => {
    stubServer({
      apps: (url) =>
        url.searchParams.has('risk')
          ? json({ items: [], page: 1, pageSize: 25, total: 0, totalPages: 0 })
          : json({ items: times(1, () => summary('a.com')), page: 1, pageSize: 25, total: 1, totalPages: 1 }),
    });
    renderApp();
    await screen.findByText('a.com');
    fireEvent.click(screen.getByRole('button', { name: 'Low' }));
    expect(await screen.findByText('No apps match these filters.')).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'Clear filters' })[0] as HTMLElement);
    expect(await screen.findByText('a.com')).toBeTruthy();
  });

  it('shows an empty tenant as "no apps discovered"', async () => {
    stubServer({ apps: () => json({ items: [], page: 1, pageSize: 25, total: 0, totalPages: 0 }) });
    renderApp();
    expect(await screen.findByText('No AI apps discovered for this tenant yet.')).toBeTruthy();
  });

  it('shows an error with retry when tenants cannot be loaded', async () => {
    let fail = true;
    const fetchMock = stubServer();
    const answer = fetchMock.getMockImplementation() as (input: string, init?: RequestInit) => Promise<Response>;
    fetchMock.mockImplementation((input: string, init?: RequestInit) =>
      fail && input === '/api/tenants'
        ? Promise.resolve(json({ error: { code: 'SERVICE_UNAVAILABLE', message: 'Database is busy' } }, 503))
        : answer(input, init),
    );
    renderApp();
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText("Couldn't load tenants")).toBeTruthy();
    fail = false;
    fireEvent.click(within(alert).getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('acme-corp-app.com')).toBeTruthy();
  });

  it('explains how to seed when there are no tenants', async () => {
    stubServer({ tenants: [] });
    renderApp();
    expect(await screen.findByText(/No data yet/)).toBeTruthy();
  });

  it('shows a server error with its request id, and retries', async () => {
    let fail = true;
    stubServer({
      apps: () =>
        fail
          ? json({ error: { code: 'INTERNAL_ERROR', message: 'Something went wrong', requestId: 'req-42' } }, 500)
          : json({ items: [summary('back.com')], page: 1, pageSize: 25, total: 1, totalPages: 1 }),
    });
    renderApp();
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText("Couldn't load the inventory")).toBeTruthy();
    expect(within(alert).getByText('Request id: req-42')).toBeTruthy();
    fail = false;
    fireEvent.click(within(alert).getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('back.com')).toBeTruthy();
  });

  it('says the server is unreachable when the network fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    renderApp();
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText(/server is unreachable/)).toBeTruthy();
  });

  it('rejects a malformed response instead of rendering it', async () => {
    stubServer({ apps: () => json({ items: [{ domain: 'x.com' }], page: 1, pageSize: 25, total: 1, totalPages: 1 }) });
    renderApp();
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText('The server sent an unexpected response')).toBeTruthy();
  });
});
