import { test, expect } from '@playwright/test';
import {
  API_URL,
  decodeQrDataUrl,
  expectNoHorizontalOverflow,
  getNodes,
  localJoinUrl,
  waitFor,
  watchBrowserIssues,
  MOBILE_UA,
} from './helpers';

test('QR lifecycle TEST 1–13: LAN QR decode, mobile register, dashboard update, disconnect', async ({ page: host, browser, context }) => {
  test.setTimeout(120_000);
  const hostIssues = watchBrowserIssues(host, 'qr-host');
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: 'http://localhost:5173' });

  // TEST 1–2: open dashboard and start a session.
  await host.goto('/dashboard');
  await expect(host.getByText('No active computing session').first()).toBeVisible();
  await host.getByRole('button', { name: /New Compute Session|Connect Device/ }).first().click();

  // TEST 6–7: QR rendered, decoded programmatically, exact LAN URL.
  const qr = host.getByTestId('session-qr');
  await expect(qr).toBeVisible({ timeout: 30_000 });
  const joinUrl = await qr.getAttribute('data-join-url');
  expect(joinUrl).toMatch(/^http:\/\/192\.168\.1\.100:5173\/join\/[^.]+\..+/);
  expect(joinUrl).not.toContain('localhost');
  const src = await qr.getAttribute('src');
  expect(decodeQrDataUrl(src!)).toBe(joinUrl);
  await expect(host.getByText(joinUrl!).first()).toBeVisible();
  await expect(host.getByText(/Waiting for device|devices online/).first()).toBeVisible();

  const tokenPart = joinUrl!.split('/join/')[1];
  const dot = tokenPart.indexOf('.');
  const sessionId = tokenPart.slice(0, dot);
  const joinToken = tokenPart.slice(dot + 1);

  // TEST 3–5: backend session exists, token was received, URL is correct.
  const sessionRes = await fetch(`${API_URL}/api/sessions/${sessionId}`, {
    headers: { 'x-join-token': joinToken },
  });
  expect(sessionRes.status).toBe(200);
  const networkRes = await fetch(`${API_URL}/api/network-info`);
  expect(networkRes.status).toBe(200);
  const network = (await networkRes.json() as { network: { lanFrontendOrigin: string; lanBackendOrigin: string } }).network;
  expect(network.lanFrontendOrigin).toBe('http://192.168.1.100:5173');
  expect(network.lanBackendOrigin).toBe('http://192.168.1.100:4000');

  // Copy Link uses the exact joining URL.
  await host.getByRole('button', { name: /Copy Link/ }).click();
  await expect(host.getByRole('button', { name: /Copied!/ })).toBeVisible();
  expect(await host.evaluate(() => navigator.clipboard.readText())).toBe(joinUrl);

  // TEST 8–10: open equivalent local path, mobile page loads, node registers.
  const nodeContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    userAgent: MOBILE_UA,
  });
  try {
    const nodePage = await nodeContext.newPage();
    const nodeIssues = watchBrowserIssues(nodePage, 'qr-node');
    await nodePage.goto(localJoinUrl(joinUrl!));
    await expect(nodePage.getByText(/Awaiting approval/).first()).toBeVisible({ timeout: 30_000 });
    await expectNoHorizontalOverflow(nodePage);
    await nodePage.getByRole('button', { name: /Participate in Computing/ }).click();
    await expect(nodePage.getByText(/Connected — heartbeat/)).toBeVisible({ timeout: 30_000 });

    // TEST 11: node appears on dashboard/API as online.
    const nodes = await waitFor('registered node online', async () => {
      const list = await getNodes(sessionId, joinToken);
      return list.length === 1 && list[0].status !== 'offline' ? list : null;
    });
    expect(nodes[0].deviceLabel).toBeTruthy();
    await expect(host.getByText(/1 device online|1 Device/).first()).toBeVisible({ timeout: 30_000 });

    // TEST 12–13: graceful disconnect updates dashboard/API.
    await nodePage.getByRole('button', { name: /Disconnect/ }).first().click();
    await waitFor('node removed or offline after disconnect', async () => {
      const list = await getNodes(sessionId, joinToken);
      return list.length === 0 || list.every((n) => n.status === 'offline') ? list : null;
    });
    await expect(host.getByText(/Waiting for device|0 devices online/).first()).toBeVisible({ timeout: 30_000 });
    nodeIssues.assertClean();
  } finally {
    await nodeContext.close().catch(() => undefined);
  }

  hostIssues.assertClean();
});

test('responsive routes have no horizontal overflow', async ({ page }) => {
  const issues = watchBrowserIssues(page, 'responsive');
  for (const viewport of [
    { width: 320, height: 700 },
    { width: 390, height: 844 },
    { width: 768, height: 1024 },
    { width: 1440, height: 900 },
  ]) {
    await page.setViewportSize(viewport);
    for (const path of ['/', '/dashboard', '/dashboard/model', '/settings']) {
      await page.goto(path);
      await expect(page.locator('body')).toBeVisible();
      await expectNoHorizontalOverflow(page);
    }
  }
  issues.assertClean();
});

test('invalid and malformed join links show meaningful errors', async ({ page }) => {
  await page.goto('/join/not-a-valid-token');
  await expect(page.getByText(/invalid|expired|Could not|Connection failed/i).first()).toBeVisible({ timeout: 30_000 });
  await expectNoHorizontalOverflow(page);
});
