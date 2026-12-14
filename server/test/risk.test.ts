import { map, mapValues } from 'lodash-es';
import { describe, expect, it } from 'vitest';
import { Verdict, type AppStats } from '../src/domain/apps.js';
import { RISK_THRESHOLDS } from '../src/risk/config.js';
import { assessTenantRisk, exposurePercentile, levelFor, RiskLevel } from '../src/risk/score.js';

const app = (appDomain: string, inputCount: number, overrides: Partial<AppStats> = {}): AppStats => ({
  tenantId: 't',
  appDomain,
  eventCount: inputCount * 2,
  inputCount,
  fileCount: 0,
  userCount: 1,
  firstSeen: 0,
  lastSeen: 0,
  verdict: Verdict.Unreviewed,
  verdictUpdatedAt: null,
  ...overrides,
});

describe('exposurePercentile', () => {
  it('ranks the top app 100 and the bottom 0', () => {
    expect(exposurePercentile(10, [1, 5, 10])).toBe(100);
    expect(exposurePercentile(1, [1, 5, 10])).toBe(0);
    expect(exposurePercentile(5, [1, 5, 10])).toBe(50);
  });

  it('gives tied apps the same score (ties count half)', () => {
    expect(exposurePercentile(5, [5, 5, 5])).toBe(50);
    expect(exposurePercentile(5, [1, 5, 5, 9])).toBe(50);
  });

  it('scores 0 when no data was sent, whatever the others', () => {
    expect(exposurePercentile(0, [0, 0])).toBe(0);
    expect(exposurePercentile(0, [0])).toBe(0);
  });

  it('scores a lone app that received data 100', () => {
    expect(exposurePercentile(3, [3])).toBe(100);
  });

  it('stays within 0-100', () => {
    for (const v of [1, 2, 3, 4, 5]) {
      const score = exposurePercentile(v, [1, 2, 3, 4, 5]);
      expect(score).toBeGreaterThanOrEqual(0);
      expect(score).toBeLessThanOrEqual(100);
    }
  });
});

describe('assessTenantRisk', () => {
  it('returns an empty result for a tenant with no apps', () => {
    expect(assessTenantRisk([])).toEqual({});
  });

  it('scores by input events only: domain, files, users and recency do not matter', () => {
    const risk = assessTenantRisk([
      app('free-gpt-unlimited.io', 3, { fileCount: 3, userCount: 50, lastSeen: Date.now() }),
      app('chatgpt.com', 90),
      app('claude.ai', 40),
    ]);
    expect(mapValues(risk, 'score')).toEqual({ 'chatgpt.com': 100, 'claude.ai': 50, 'free-gpt-unlimited.io': 0 });
  });

  it('assigns levels by thirds and explains each score', () => {
    const apps = map([10, 20, 30, 40, 50, 60, 70], (n, i) => app(`app${i}.com`, n));
    const risk = assessTenantRisk(apps);
    expect(risk['app0.com']).toMatchObject({ level: RiskLevel.Low, inputEvents: 10 });
    expect(risk['app3.com']).toMatchObject({ level: RiskLevel.Medium, score: 50 });
    expect(risk['app6.com']).toMatchObject({ level: RiskLevel.High, score: 100 });
    expect(risk['app6.com']?.reason).toBe('70 events sent data to this app, #1 of 7 apps in this tenant');
    expect(risk['app0.com']?.reason).toBe('10 events sent data to this app, #7 of 7 apps in this tenant');
  });

  it('explains an app with no data sent', () => {
    const risk = assessTenantRisk([app('a.com', 0), app('b.com', 5)]);
    expect(risk['a.com']).toMatchObject({ score: 0, level: RiskLevel.Low, reason: 'No data sent to this app' });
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
