import { describe, expect, it } from 'vitest';
import { appListSchema, toSearchParams, type AppListQuery } from '../src/api/apps';
import { defaultOrder, nextSort } from '../src/features/inventory/listQuery';

const base: AppListQuery = {
  verdict: [],
  risk: [],
  search: '',
  violationsOnly: false,
  sort: 'risk',
  order: 'desc',
  page: 1,
  pageSize: 25,
};

describe('toSearchParams', () => {
  it('leaves out empty filters', () => {
    expect(toSearchParams(base)).toBe('sort=risk&order=desc&page=1&pageSize=25');
  });

  it('joins multi-value filters with commas and encodes search', () => {
    const qs = new URLSearchParams(
      toSearchParams({ ...base, verdict: ['allowed', 'blocked'], risk: ['high'], search: 'a&b c', page: 3 }),
    );
    expect(qs.get('verdict')).toBe('allowed,blocked');
    expect(qs.get('risk')).toBe('high');
    expect(qs.get('search')).toBe('a&b c');
    expect(qs.get('page')).toBe('3');
  });

  it('adds violation=true only when the violations filter is on', () => {
    expect(new URLSearchParams(toSearchParams({ ...base, violationsOnly: true })).get('violation')).toBe('true');
    expect(new URLSearchParams(toSearchParams(base)).has('violation')).toBe(false);
  });
});

describe('sorting', () => {
  it('sorts domain A→Z and everything else biggest / newest first by default', () => {
    expect(defaultOrder('domain')).toBe('asc');
    expect(defaultOrder('events')).toBe('desc');
    expect(defaultOrder('lastSeen')).toBe('desc');
  });

  it('flips the order on the active column and starts a new column at its default', () => {
    expect(nextSort({ sort: 'risk', order: 'desc' }, 'risk')).toEqual({ sort: 'risk', order: 'asc' });
    expect(nextSort({ sort: 'risk', order: 'asc' }, 'risk')).toEqual({ sort: 'risk', order: 'desc' });
    expect(nextSort({ sort: 'risk', order: 'asc' }, 'domain')).toEqual({ sort: 'domain', order: 'asc' });
    expect(nextSort({ sort: 'domain', order: 'asc' }, 'users')).toEqual({ sort: 'users', order: 'desc' });
  });
});

describe('appListSchema', () => {
  const row = {
    domain: 'chatgpt.com',
    events: 3,
    users: 2,
    inputEvents: 2,
    fileEvents: 0,
    firstSeen: '2026-12-01T00:00:00.000Z',
    lastSeen: '2026-12-02T00:00:00.000Z',
    verdict: 'unreviewed',
    verdictUpdatedAt: null,
    violation: null,
    risk: { score: 50, level: 'medium', inputEvents: 2, knownVendor: true, reason: 'r', steps: [] },
  };
  const list = { items: [row], page: 1, pageSize: 25, total: 1, totalPages: 1 };

  it('accepts the server response', () => {
    expect(appListSchema.safeParse(list).success).toBe(true);
  });

  it.each([
    ['an unknown verdict', { ...row, verdict: 'maybe' }],
    ['an unknown risk level', { ...row, risk: { ...row.risk, level: 'extreme' } }],
    ['a score above 100', { ...row, risk: { ...row.risk, score: 101 } }],
    ['a missing field', { ...row, users: undefined }],
    [
      'an unknown risk step',
      { ...row, risk: { ...row.risk, steps: [{ id: 'magic', applied: true, score: 1, detail: '' }] } },
    ],
    ['risk without steps', { ...row, risk: { ...row.risk, steps: undefined } }],
  ])('rejects %s', (_name, item) => {
    expect(appListSchema.safeParse({ ...list, items: [item] }).success).toBe(false);
  });
});
