import { isFinite, isNaN, map, max, min, sum, values } from 'lodash-es';
import { describe, expect, it } from 'vitest';
import { Verdict, type AppStats } from '../src/domain/apps.js';
import { RISK_THRESHOLDS, RISK_WEIGHTS } from '../src/risk/config.js';
import { assessRisk, domainHeuristics, levelFor, RiskLevel } from '../src/risk/score.js';

const NOW = Date.UTC(2026, 11, 14, 12);
const DAY = 86_400_000;

const app = (overrides: Partial<AppStats> = {}): AppStats => ({
  tenantId: 't',
  appDomain: 'chatgpt.com',
  eventCount: 100,
  inputCount: 50,
  fileCount: 0,
  userCount: 10,
  firstSeen: NOW - 60 * DAY,
  lastSeen: NOW - 2 * DAY,
  verdict: Verdict.Unreviewed,
  verdictUpdatedAt: null,
  ...overrides,
});
const ctx = { tenantUsers: 100, now: NOW };
const points = (a: AppStats, key: string, c = ctx) => assessRisk(a, c).factors.find((f) => f.key === key)?.points;

describe('risk config', () => {
  it('weights sum to 100', () => {
    expect(sum(values(RISK_WEIGHTS))).toBe(100);
  });
});

describe('domainHeuristics', () => {
  it.each(['chatgpt.com', 'claude.ai', 'gemini.google.com', 'github.copilot'])('finds nothing in %s', (d) => {
    expect(domainHeuristics(d)).toEqual({ signal: 0, hits: [] });
  });

  it('flags a risky TLD', () => {
    expect(domainHeuristics('nova-chat.xyz').signal).toBe(0.5);
  });

  it('flags bait words and many hyphens, capped at 1', () => {
    const result = domainHeuristics('free-gpt-unlimited.io');
    expect(result.signal).toBe(1);
    expect(result.hits.join(' ')).toContain('free, unlimited');
  });

  it('flags digits', () => {
    expect(domainHeuristics('gpt4chat.com').hits).toContain('digits in name');
  });
});

describe('assessRisk', () => {
  it('returns a 0-100 score, a level and six explained factors', () => {
    const risk = assessRisk(app(), ctx);
    expect(risk.score).toBeGreaterThanOrEqual(0);
    expect(risk.score).toBeLessThanOrEqual(100);
    expect(risk.factors.map((f) => f.key)).toEqual([
      'vendorTrust',
      'domainHeuristics',
      'fileUploads',
      'dataInput',
      'reach',
      'recency',
    ]);
    for (const f of risk.factors) expect(f.reason).not.toBe('');
  });

  it('scores an unknown vendor higher than a catalog one with identical usage', () => {
    expect(assessRisk(app({ appDomain: 'unknown-ai.com' }), ctx).score).toBeGreaterThan(
      assessRisk(app({ appDomain: 'chatgpt.com' }), ctx).score,
    );
  });

  it('ranks the planted sketchy domains above every catalog app at the same usage', () => {
    const planted = ['nova-ai-chat.xyz', 'free-gpt-unlimited.io', 'ai-tools-cheap.io'];
    const known = ['chatgpt.com', 'cursor.sh', 'character.ai', 'pi.ai'];
    const minPlanted = min(map(planted, (d) => assessRisk(app({ appDomain: d }), ctx).score));
    const maxKnown = max(map(known, (d) => assessRisk(app({ appDomain: d }), ctx).score));
    expect(minPlanted).toBeGreaterThan(maxKnown ?? 100);
    for (const d of planted) expect(assessRisk(app({ appDomain: d }), ctx).level).toBe(RiskLevel.High);
  });

  it('grows with file uploads and saturates at 30%', () => {
    expect(points(app({ fileCount: 0 }), 'fileUploads')).toBe(0);
    expect(points(app({ fileCount: 15 }), 'fileUploads')).toBe(RISK_WEIGHTS.fileUploads / 2);
    expect(points(app({ fileCount: 30 }), 'fileUploads')).toBe(RISK_WEIGHTS.fileUploads);
    expect(points(app({ fileCount: 90 }), 'fileUploads')).toBe(RISK_WEIGHTS.fileUploads);
  });

  it('adds input risk only above a 50% input share', () => {
    expect(points(app({ inputCount: 40 }), 'dataInput')).toBe(0);
    expect(points(app({ inputCount: 100 }), 'dataInput')).toBe(RISK_WEIGHTS.dataInput);
  });

  it('scales reach with the share of tenant users, saturating at 50%', () => {
    expect(points(app({ userCount: 25 }), 'reach')).toBe(RISK_WEIGHTS.reach / 2);
    expect(points(app({ userCount: 80 }), 'reach')).toBe(RISK_WEIGHTS.reach);
  });

  it.each([
    [1, 1],
    [7, 1],
    [20, 0.5],
    [45, 0],
  ])('recency: last seen %i days ago gives signal %d', (days, signal) => {
    const f = assessRisk(app({ lastSeen: NOW - days * DAY }), ctx).factors.find((x) => x.key === 'recency');
    expect(f?.signal).toBe(signal);
  });

  it('never produces NaN for empty edge cases (0 events, 0 tenant users)', () => {
    const risk = assessRisk(app({ eventCount: 0, inputCount: 0, fileCount: 0, userCount: 0 }), {
      tenantUsers: 0,
      now: NOW,
    });
    expect(isNaN(risk.score)).toBe(false);
    for (const f of risk.factors) expect(isFinite(f.points)).toBe(true);
  });

  it('clamps inconsistent inputs (more files than events, last seen in the future)', () => {
    const risk = assessRisk(app({ fileCount: 500, lastSeen: NOW + DAY }), ctx);
    expect(risk.score).toBeLessThanOrEqual(100);
    expect(points(app({ fileCount: 500 }), 'fileUploads')).toBe(RISK_WEIGHTS.fileUploads);
  });
});

describe('levelFor', () => {
  it.each([
    [0, RiskLevel.Low],
    [RISK_THRESHOLDS.medium - 1, RiskLevel.Low],
    [RISK_THRESHOLDS.medium, RiskLevel.Medium],
    [RISK_THRESHOLDS.high - 1, RiskLevel.Medium],
    [RISK_THRESHOLDS.high, RiskLevel.High],
    [100, RiskLevel.High],
  ])('score %i is %s', (score, level) => {
    expect(levelFor(score)).toBe(level);
  });
});
