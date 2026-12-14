import { keys, map, mapValues, take } from 'lodash-es';
import { describe, expect, it } from 'vitest';
import { Verdict, type AppStats } from '../src/domain/apps.js';
import { CATALOG, isKnownApp } from '../src/risk/catalog.js';
import { RISK_THRESHOLDS } from '../src/risk/config.js';
import { assessTenantRisk, exposurePercentile, levelFor, RiskLevel, RiskStepId } from '../src/risk/score.js';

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
  violationCount: 0,
  violationLastSeen: null,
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

  it('scores known apps by input events only: files, users and recency do not matter', () => {
    const risk = assessTenantRisk([
      app('perplexity.ai', 3, { fileCount: 3, userCount: 50, lastSeen: Date.now() }),
      app('chatgpt.com', 90),
      app('claude.ai', 40),
    ]);
    expect(mapValues(risk, 'score')).toEqual({ 'chatgpt.com': 100, 'claude.ai': 50, 'perplexity.ai': 0 });
    expect(mapValues(risk, 'knownVendor')).toEqual({ 'chatgpt.com': true, 'claude.ai': true, 'perplexity.ai': true });
  });

  it('raises an app missing from the catalog to at least medium', () => {
    const risk = assessTenantRisk([app('free-gpt-unlimited.io', 3), app('chatgpt.com', 90), app('claude.ai', 40)]);
    expect(risk['free-gpt-unlimited.io']).toMatchObject({
      score: RISK_THRESHOLDS.medium,
      level: RiskLevel.Medium,
      inputEvents: 3,
      knownVendor: false,
    });
    expect(risk['free-gpt-unlimited.io']?.reason).toBe(
      'Unknown vendor (not in the catalog), so at least medium. 3 events sent data to this app, #3 of 3 apps in this tenant',
    );
  });

  it('keeps a higher exposure score for an unknown app (the catalog is only a floor)', () => {
    const risk = assessTenantRisk([app('nova-ai-chat.xyz', 90), app('chatgpt.com', 40), app('claude.ai', 10)]);
    expect(risk['nova-ai-chat.xyz']).toMatchObject({ score: 100, level: RiskLevel.High, knownVendor: false });
  });

  it('raises an unknown app with no data sent to medium too', () => {
    const risk = assessTenantRisk([app('nova-ai-chat.xyz', 0), app('chatgpt.com', 5)]);
    expect(risk['nova-ai-chat.xyz']).toMatchObject({ score: RISK_THRESHOLDS.medium, level: RiskLevel.Medium });
    expect(risk['nova-ai-chat.xyz']?.reason).toBe(
      'Unknown vendor (not in the catalog), so at least medium. No data sent to this app',
    );
  });

  it('assigns levels by thirds and explains each score', () => {
    const domains = take(keys(CATALOG), 7);
    const apps = map([10, 20, 30, 40, 50, 60, 70], (n, i) => app(domains[i] ?? '', n));
    const risk = assessTenantRisk(apps);
    const [first, , , middle, , , last] = domains;
    expect(risk[first ?? '']).toMatchObject({ level: RiskLevel.Low, inputEvents: 10 });
    expect(risk[middle ?? '']).toMatchObject({ level: RiskLevel.Medium, score: 50 });
    expect(risk[last ?? '']).toMatchObject({ level: RiskLevel.High, score: 100 });
    expect(risk[last ?? '']?.reason).toBe('70 events sent data to this app, #1 of 7 apps in this tenant');
    expect(risk[first ?? '']?.reason).toBe('10 events sent data to this app, #7 of 7 apps in this tenant');
  });

  it('explains an app with no data sent', () => {
    const risk = assessTenantRisk([app('claude.ai', 0), app('chatgpt.com', 5)]);
    expect(risk['claude.ai']).toMatchObject({ score: 0, level: RiskLevel.Low, reason: 'No data sent to this app' });
  });
});

describe('allowed verdict', () => {
  const tenant = (verdict: Verdict, domain = 'chatgpt.com') => [
    app(domain, 90, { verdict }),
    app('claude.ai', 40),
    app('perplexity.ai', 3),
  ];

  it('scores an allowed app 0 (low) and says why, keeping its exposure basis', () => {
    const risk = assessTenantRisk(tenant(Verdict.Allowed))['chatgpt.com'];
    expect(risk).toMatchObject({ score: 0, level: RiskLevel.Low, inputEvents: 90 });
    expect(risk?.reason).toBe('Allowed by your team. 90 events sent data to this app, #1 of 3 apps in this tenant');
  });

  it('beats the unknown-vendor floor: the team decided', () => {
    const risk = assessTenantRisk(tenant(Verdict.Allowed, 'nova-ai-chat.xyz'))['nova-ai-chat.xyz'];
    expect(risk).toMatchObject({ score: 0, level: RiskLevel.Low, knownVendor: false });
    expect(risk?.reason).toMatch(/^Allowed by your team/);
  });

  it.each([Verdict.Blocked, Verdict.Unreviewed])('leaves a %s app scored by exposure', (verdict) => {
    expect(assessTenantRisk(tenant(verdict))['chatgpt.com']).toMatchObject({ score: 100, level: RiskLevel.High });
  });

  it('does not change the other apps when one is allowed (ranking still counts it)', () => {
    const before = assessTenantRisk(tenant(Verdict.Unreviewed));
    const after = assessTenantRisk(tenant(Verdict.Allowed));
    expect(after['claude.ai']).toEqual(before['claude.ai']);
    expect(after['perplexity.ai']).toEqual(before['perplexity.ai']);
  });
});

describe('score steps (risk explanation)', () => {
  const steps = (apps: AppStats[], domain: string) => assessTenantRisk(apps)[domain]?.steps ?? [];

  it('always lists the three rules in order, and the last step is the final score', () => {
    const apps = [
      app('chatgpt.com', 90),
      app('nova-ai-chat.xyz', 3),
      app('claude.ai', 40, { verdict: Verdict.Allowed }),
    ];
    const risk = assessTenantRisk(apps);
    for (const assessment of Object.values(risk)) {
      expect(map(assessment.steps, 'id')).toEqual([
        RiskStepId.Exposure,
        RiskStepId.CatalogFloor,
        RiskStepId.AllowedOverride,
      ]);
      expect(assessment.steps.at(-1)?.score).toBe(assessment.score);
    }
  });

  it('explains a known vendor: exposure only, catalog names the vendor', () => {
    const [exposure, catalog, allowed] = steps([app('chatgpt.com', 90), app('claude.ai', 40)], 'chatgpt.com');
    expect(exposure).toEqual({
      id: RiskStepId.Exposure,
      applied: true,
      score: 100,
      detail: '90 events sent data to this app, #1 of 2 apps in this tenant: exposure 100 of 100',
    });
    expect(catalog).toEqual({
      id: RiskStepId.CatalogFloor,
      applied: false,
      score: 100,
      detail: 'ChatGPT by OpenAI is in the catalog of known apps: no change',
    });
    expect(allowed).toMatchObject({ applied: false, score: 100, detail: 'Verdict is unreviewed: no change' });
  });

  it('explains the catalog floor raising an unknown vendor', () => {
    const [, catalog] = steps([app('nova-ai-chat.xyz', 3), app('chatgpt.com', 90)], 'nova-ai-chat.xyz');
    expect(catalog).toMatchObject({
      applied: true,
      score: 34,
      detail: 'Not in the catalog of known apps: raised to 34 (medium)',
    });
  });

  it('says when the floor matched but the score was already above it', () => {
    const [, catalog] = steps([app('nova-ai-chat.xyz', 90), app('chatgpt.com', 3)], 'nova-ai-chat.xyz');
    expect(catalog).toMatchObject({
      applied: true,
      score: 100,
      detail: 'Not in the catalog of known apps: at least 34, already above it',
    });
  });

  it('explains the allowed override last, after the floor', () => {
    const result = steps(
      [app('nova-ai-chat.xyz', 3, { verdict: Verdict.Allowed }), app('chatgpt.com', 90)],
      'nova-ai-chat.xyz',
    );
    expect(map(result, 'score')).toEqual([0, 34, 0]);
    expect(result[2]).toMatchObject({ applied: true, detail: 'Allowed by your team: set to 0' });
  });

  it('explains an app with no data sent', () => {
    const [exposure] = steps([app('claude.ai', 0), app('chatgpt.com', 5)], 'claude.ai');
    expect(exposure).toMatchObject({ score: 0, detail: 'No data sent to this app: exposure 0' });
  });
});

describe('catalog', () => {
  it('knows the well-known seed apps and not the planted ones', () => {
    expect(isKnownApp('chatgpt.com')).toBe(true);
    expect(isKnownApp('nova-ai-chat.xyz')).toBe(false);
    expect(isKnownApp('free-gpt-unlimited.io')).toBe(false);
    expect(isKnownApp('ai-tools-cheap.io')).toBe(false);
  });

  it('matches exact normalized domains only', () => {
    expect(isKnownApp('')).toBe(false);
    expect(isKnownApp('fake-chatgpt.com')).toBe(false);
    expect(isKnownApp('toString')).toBe(false);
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
