import { test, expect, type Browser, type Page } from '@playwright/test';
import { makeMultiMeshGlb } from '../fixtures/glb';
import { getNodes, localJoinUrl, waitFor, watchBrowserIssues, MOBILE_UA } from './helpers';

/**
 * Regression investigation (17 Dec 2026): the frontend rework agent's live
 * E2E with the built-in demo GLB reported distributed-vs-local max diff
 * 1.50e+0 — verification FAILED — while the earlier scripted E2E reported
 * diff 0. These tests reproduce the host reconstruction path end-to-end
 * (demo GLB + generated multi-mesh/multi-batch GLB, default scale 1.5×)
 * and assert the §20 acceptance bar: diff ≤ 1e-5.
 *
 * Suspected race (to be confirmed by these runs): a fast node's result
 * can reach the host over Socket.IO before startDistribution()'s
 * Promise.all resolves and setTasks()/setTaskPayloads() run. The
 * reconstruction effect depends only on `allResultsIn`, and silently
 * `continue`s past a missing payload, zero-filling that batch — for the
 * demo triangle (max local coordinate 1.5) that yields diff exactly 1.5.
 * RECON_DELAY_MS holds the POST /api/tasks *response* after the server
 * has dispatched the task, deterministically creating that ordering
 * (result arrives while the host still thinks it is creating tasks).
 * Set RECON_DELAY_MS=0 to try the natural timing.
 */
const DELAY_MS = Number(process.env.RECON_DELAY_MS ?? 2_500);

async function runReconstruction(
  host: Page,
  browser: Browser,
  setupModel: () => Promise<void>,
  expectedTasks: number,
  label: string,
): Promise<number> {
  await host.goto('/dashboard/model');
  await setupModel();
  await expect(host.locator('canvas')).toHaveCount(0);
  await host.getByLabel('Preparation target in seconds', { exact: true }).fill('1');
  await host.getByRole('button', { name: 'CREATE', exact: true }).click();
  await host.waitForURL(/\/dashboard\/session\//, { timeout: 30_000 });
  const href = await host.locator('a[href*="/join/"]').first().getAttribute('href');
  expect(href).toBeTruthy();
  const joinUrl = new URL(href!, 'http://localhost:5173').toString();
  expect(joinUrl).toMatch(/^http:\/\/192\.168\.1\.100:5173\/join\//);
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
    const nodeIssues = watchBrowserIssues(nodePage, label);
    await nodePage.goto(localJoinUrl(joinUrl));
    await nodePage.getByRole('button', { name: /Participate in Computing/ }).click();
    await waitFor('node registered', async () => {
      const nodes = await getNodes(sessionId, joinToken);
      return nodes.length === 1 ? nodes : null;
    });

    if (DELAY_MS > 0) {
      await host.route('**/api/tasks', async (route) => {
        const response = await route.fetch(); // server dispatches to node now
        await new Promise((r) => setTimeout(r, DELAY_MS)); // result beats the response
        await route.fulfill({ response });
      });
    }

    await expect(host.getByTestId('minimum-node-status')).toContainText('1 / 1 online', { timeout: 30_000 });
    await host.getByRole('button', { name: 'Start Processing', exact: true }).click();
    await expect(host.getByText('Stage 3 · Processing')).toBeVisible({ timeout: 30_000 });
    await host.waitForURL(/tab=results/, { timeout: 60_000 });
    await expect(host.getByTestId('reconstruction-viewer')).toBeVisible({ timeout: 30_000 });
    await expect
      .poll(async () => host.getByTestId('reconstruction-viewer').getAttribute('data-reveal-state'), { timeout: 30_000 })
      .toBe('interactive');
    const diffAlert = host.getByText(/Distributed vs local: max diff/);
    await expect(diffAlert).toBeVisible({ timeout: 30_000 });
    const text = await diffAlert.innerText();
    const m = text.match(/max diff\s+([0-9.eE+-]+)/);
    expect(m, `could not parse diff from "${text}"`).not.toBeNull();
    const diff = Number(m![1]);
    console.log(`[recon:${label}] delay=${DELAY_MS}ms displayed max diff = ${diff} ("${text.trim()}")`);
    nodeIssues.assertClean();
    return diff;
  } finally {
    await ctx.close().catch(() => undefined);
  }
}

test('reconstruction: demo GLB (1 batch) matches local within 1e-5', async ({ page: host, browser }) => {
  const diff = await runReconstruction(
    host,
    browser,
    async () => {
      await host.getByRole('button', { name: /Load demo triangle/ }).click();
      await expect(host.getByText('VERTEX COUNT')).toBeVisible({ timeout: 30_000 });
      await expect(host.getByText('3', { exact: true }).first()).toBeVisible();
    },
    1,
    'demo',
  );
  expect(diff, 'demo GLB distributed vs local diff must be within 1e-5').toBeLessThanOrEqual(1e-5);
});

test('reconstruction: multi-mesh GLB (3 meshes, 3 batches) matches local within 1e-5', async ({
  page: host,
  browser,
}) => {
  const diff = await runReconstruction(
    host,
    browser,
    async () => {
      await host.locator('input[type="file"]').setInputFiles({
        name: 'e2e-multi-mesh.glb',
        mimeType: 'model/gltf-binary',
        buffer: makeMultiMeshGlb(3, 7_998),
      });
      await expect(host.getByText('VERTEX COUNT')).toBeVisible({ timeout: 30_000 });
      await expect(host.getByText('23,994', { exact: true }).first()).toBeVisible();
      await expect(host.getByText('MESH COUNT')).toBeVisible();
    },
    3,
    'multi-mesh',
  );
  expect(diff, 'multi-mesh distributed vs local diff must be within 1e-5').toBeLessThanOrEqual(1e-5);
});
