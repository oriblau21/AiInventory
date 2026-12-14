import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

const API = 'http://localhost:4100';
const TENANT = 'e2e-corp';
let counter = 0;

const event = (appDomain: string, overrides: Record<string, string> = {}) => {
  counter += 1;
  return {
    event_id: `e2e-${Date.now()}-${counter}`,
    tenant_id: TENANT,
    user: `user${counter % 3}@e2e.com`,
    app_domain: appDomain,
    timestamp: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
    direction: 'input',
    content_type: 'text',
    ...overrides,
  };
};

async function ingest(request: APIRequestContext, events: unknown[]): Promise<void> {
  const res = await request.post(`${API}/events`, { headers: { 'X-Tenant-Id': TENANT }, data: events });
  expect(res.ok()).toBe(true);
}

const appNames = (page: Page) => page.locator('table.inventory tbody button.domain');

test('discover, review and catch a blocked app still in use', async ({ page, request }) => {
  await ingest(request, [
    ...Array.from({ length: 6 }, () => event('chatgpt.com')),
    event('claude.ai'),
    event('claude.ai', { content_type: 'file' }),
    event('nova-ai-chat.xyz'),
  ]);

  // Inventory: riskiest first, unknown vendor tagged.
  await page.goto('/');
  await expect(page.getByText('Server online')).toBeVisible();
  await expect(appNames(page)).toHaveText(['chatgpt.com', 'claude.ai', 'nova-ai-chat.xyz']);
  await expect(page.getByRole('row', { name: /nova-ai-chat\.xyz/ }).getByText('Unknown vendor')).toBeVisible();

  // Filter and clear.
  await page.getByRole('button', { name: 'High', exact: true }).click();
  await expect(appNames(page)).toHaveText(['chatgpt.com']);
  await page.getByRole('button', { name: 'Clear filters' }).first().click();
  await expect(appNames(page)).toHaveCount(3);

  // Detail: explanation, then allow → risk 0.
  await page.getByRole('button', { name: 'claude.ai' }).click();
  const panel = page.getByRole('dialog', { name: 'Details for claude.ai' });
  await expect(panel.getByRole('heading', { name: /Why this score/ })).toBeVisible();
  await expect(panel.getByText('Top users')).toBeVisible();
  await panel.getByRole('button', { name: 'Allow' }).click();
  await expect(panel.getByText('Low · 0')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(page.getByRole('row', { name: /claude\.ai/ }).getByText('Allowed')).toBeVisible();

  // Block nova, then someone uses it again → violation.
  await page.getByRole('button', { name: 'nova-ai-chat.xyz' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Block' }).click();
  await expect(page.getByRole('dialog').getByText('Blocked', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await ingest(request, [event('nova-ai-chat.xyz', { timestamp: new Date(Date.now() + 1000).toISOString() })]);
  await page.reload();
  await expect(page.getByRole('row', { name: /nova-ai-chat\.xyz/ }).getByText('Used after block · 1')).toBeVisible();
  await page.getByRole('button', { name: 'Used after block' }).click();
  await expect(appNames(page)).toHaveText(['nova-ai-chat.xyz']);
});
