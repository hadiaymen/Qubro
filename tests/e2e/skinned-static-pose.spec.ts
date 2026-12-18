import { test, expect } from '@playwright/test';
import { makeSkinnedAnimatedGlb } from '../fixtures/glb';
import {
  decodeQrDataUrl,
  getNodes,
  getTasks,
  localJoinUrl,
  waitFor,
  watchBrowserIssues,
  MOBILE_UA,
} from './helpers';

/**
 * Regression (17 Dec 2026): the user uploaded sas__cs2_agent_model_blue.glb
 * (skinned meshes Object_7…Object_11 + animation clips) and CREATE was
 * blocked with "Unsupported GLB features detected: Skinned mesh(es)…
 * Parsed · unsupported features must be resolved".
 *
 * QUBRO now bakes skinned/morph geometry to the model's static pose at
 * parse time, shows an informative notice (animations are not played),
 * and lets the file go through the genuine distributed workflow. This
 * spec uploads a generated skinned+animated+morph GLB under the user's
 * filename and runs the full local flow with one simulated node.
 */
test('skinned+animated GLB: static-pose notice, CREATE enabled, full workflow reconstructs within 1e-5', async ({
  page: host,
  browser,
}) => {
  const hostIssues = watchBrowserIssues(host, 'skinned-host');
  await host.goto('/dashboard/model');
  await host.locator('input[type="file"]').setInputFiles({
    name: 'sas__cs2_agent_model_blue.glb',
    mimeType: 'model/gltf-binary',
    buffer: makeSkinnedAnimatedGlb(24_000),
  });

  // Informative static-pose notices replace the blocking error.
  await expect(host.getByText(/Skinned mesh\(es\) detected: QUBRO baked the model/)).toBeVisible({
    timeout: 30_000,
  });
  await expect(host.getByText(/Animation clip\(s\) detected: QUBRO does not play GLB animations/)).toBeVisible();
  await expect(host.getByText(/Morph target\(s\) detected: QUBRO baked them at their default weights/)).toBeVisible();
  await expect(host.getByText(/static pose baked, preview hidden/).first()).toBeVisible();
  await expect(host.getByText(/unsupported features must be resolved/)).toHaveCount(0);
  await expect(host.getByText(/Unsupported GLB features detected/)).toHaveCount(0);
  await expect(host.getByText('24,000', { exact: true }).first()).toBeVisible();
  await expect(host.locator('canvas')).toHaveCount(0); // no preview before CREATE

  const createButton = host.getByRole('button', { name: 'CREATE', exact: true });
  await expect(createButton).toBeEnabled();
  await host.getByLabel('Preparation target in seconds', { exact: true }).fill('1');
  await createButton.click();
  await host.waitForURL(/\/dashboard\/session\//, { timeout: 30_000 });

  // QR generated and decodes to the joining URL.
  const qrImg = host.locator('img[alt*="QR code to join"]').first();
  await expect(qrImg).toBeVisible({ timeout: 30_000 });
  const href = await host.locator('a[href*="/join/"]').first().getAttribute('href');
  expect(href).toBeTruthy();
  const joinUrl = new URL(href!, 'http://localhost:5173').toString();
  expect(joinUrl).toMatch(/^http:\/\/192\.168\.1\.100:5173\/join\//);
  const decoded = decodeQrDataUrl((await qrImg.getAttribute('src')) ?? '');
  expect(decoded).toBe(joinUrl);
  const tokenPart = joinUrl.split('/join/')[1];
  const dot = tokenPart.indexOf('.');
  const sessionId = tokenPart.slice(0, dot);
  const joinToken = tokenPart.slice(dot + 1);

  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    userAgent: MOBILE_UA,
  });
  try {
    const nodePage = await ctx.newPage();
    const nodeIssues = watchBrowserIssues(nodePage, 'skinned-node');
    await nodePage.goto(localJoinUrl(joinUrl));
    await nodePage.getByRole('button', { name: /Participate in Computing/ }).click();
    await waitFor('node registered', async () => {
      const nodes = await getNodes(sessionId, joinToken);
      return nodes.length === 1 ? nodes : null;
    });
    await expect(host.getByTestId('minimum-node-status')).toContainText('1 / 1 online', {
      timeout: 30_000,
    });

    await host.getByRole('button', { name: 'Start Processing', exact: true }).click();
    await expect(host.getByText('Stage 3 · Processing')).toBeVisible({ timeout: 30_000 });
    await host.waitForURL(/tab=results/, { timeout: 90_000 });
    await expect(host.getByTestId('reconstruction-viewer')).toBeVisible({ timeout: 30_000 });
    await expect
      .poll(async () => host.getByTestId('reconstruction-viewer').getAttribute('data-reveal-state'), {
        timeout: 30_000,
      })
      .toBe('interactive');

    const diffAlert = host.getByText(/Distributed vs local: max diff/);
    await expect(diffAlert).toBeVisible({ timeout: 30_000 });
    const text = await diffAlert.innerText();
    const m = text.match(/max diff\s+([0-9.eE+-]+)/);
    expect(m, `could not parse diff from "${text}"`).not.toBeNull();
    const diff = Number(m![1]);
    console.log(`[skinned] displayed max diff = ${diff} ("${text.trim()}")`);
    expect(diff, 'skinned static-pose distributed vs local diff must be within 1e-5').toBeLessThanOrEqual(1e-5);

    const tasks = await getTasks(sessionId, joinToken);
    expect(tasks.length).toBe(3); // 24,000 baked vertices / 8,000 per batch
    expect(tasks.every((t) => t.status === 'completed')).toBe(true);

    hostIssues.assertClean();
    nodeIssues.assertClean();
  } finally {
    await ctx.close().catch(() => undefined);
  }
});
