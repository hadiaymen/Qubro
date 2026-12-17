import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { makeGlb } from '../fixtures/glb';
import {
  decodeQrDataUrl,
  getNodes,
  getTasks,
  localJoinUrl,
  slowWorkerInitScript,
  waitFor,
  watchBrowserIssues,
  MOBILE_UA,
  type TaskInfo,
} from './helpers';

/**
 * Spec §20 acceptance scenario, with simulated nodes:
 *   1 desktop host browser + 3 mobile-viewport node browsers (headless
 *   Chromium), real backend + real frontend, real GLB upload, real QR,
 *   real Web Worker execution on each node.
 *
 * Physical smartphones cannot be tested from this VM — that part of §20
 * is OWED and is not claimed here (see tests/README.md).
 *
 * Fixture: 72,000 vertices. At the default Balanced resource mode the
 * host splits this into 9 batches of 8,000 (2 concurrent per node), so
 * distribution across 3 nodes and reassignment after a disconnect are
 * actually observable. Node workers are artificially slowed (see
 * slowWorkerInitScript) to create a deterministic mid-processing window.
 */
const VERTICES = 72_000;
const TRIANGLES = 24_000;
const EXPECTED_TASKS = 9;

test('QUBRO v5 TEST 1–13: upload hidden → CREATE → QR → minimum 3 nodes → distribute → disconnect → reveal → transform within 1e-5', async ({
  page: host,
  browser,
}, testInfo) => {
  test.setTimeout(180_000);
  const evidence: string[] = [];
  const log = (s: string) => {
    evidence.push(s);
    console.log(`[§20] ${s}`);
  };
  const hostIssues = watchBrowserIssues(host, 'host');
  const nodeIssueLogs: ReturnType<typeof watchBrowserIssues>[] = [];

  let joinUrl = '';
  let sessionId = '';
  let joinToken = '';
  const nodeContexts: BrowserContext[] = [];
  const nodePages: Page[] = [];

  try {
    await test.step('Step 1: open Qubro on the computer (landing, backend live)', async () => {
      await host.goto('/');
      await expect(host.getByText(/Your Network Is Your Supercomputer/).first()).toBeVisible();
      await expect(host.getByText(/Backend ok ·/)).toBeVisible({ timeout: 30_000 });
      log('landing rendered, backend health reported live in UI');
    });

    await test.step('TEST 1: upload a valid GLB; stats show but no model preview/canvas appears', async () => {
      await host.goto('/dashboard/model');
      await expect(host.locator('input[type="file"]')).toBeAttached();
      await host.locator('input[type="file"]').setInputFiles({
        name: 'e2e-sheet.glb',
        mimeType: 'model/gltf-binary',
        buffer: makeGlb(VERTICES),
      });
      await expect(host.getByText('VERTEX COUNT')).toBeVisible({ timeout: 30_000 });
      await expect(host.getByText(VERTICES.toLocaleString('en-US'), { exact: true }).first()).toBeVisible();
      await expect(host.getByText('TRIANGLE COUNT')).toBeVisible();
      await expect(host.getByText(TRIANGLES.toLocaleString('en-US'), { exact: true }).first()).toBeVisible();
      await expect(host.getByTestId('model-hidden-waiting')).toBeVisible();
      await expect(host.getByText(/Model held internally — preview hidden/)).toBeVisible();
      await expect(host.getByText('e2e-sheet.glb').first()).toBeVisible();
      await expect(host.locator('canvas')).toHaveCount(0);
      await expect(host.getByLabel('Minimum connected nodes', { exact: true })).toHaveValue('1');
      await expect(host.getByLabel('Preparation target in seconds', { exact: true })).toHaveValue('45');
      await host.getByLabel('Minimum connected nodes', { exact: true }).fill('3');
      log(`GLB uploaded; stats shown: ${VERTICES} vertices, ${TRIANGLES} triangles; no canvas/preview; minimum nodes set to 3, preparation default 45s`);
    });

    await test.step('Step 4: select the distributed vertex-transformation operation (Rotate)', async () => {
      await host.getByRole('combobox').first().click();
      await host.getByRole('option', { name: 'Rotate' }).click();
      await expect(host.getByText(/Rotate Y \(radians\)/)).toBeVisible();
      log('vertex-transform operation selected: rotate Y 0.60 rad (default)');
    });

    await test.step('TEST 2–3: CREATE a genuine session and QR code for the join URL', async () => {
      await host.getByRole('button', { name: 'CREATE', exact: true }).click();
      await host.waitForURL(/\/dashboard\/session\//, { timeout: 30_000 });
      await expect(host.getByRole('heading', { name: /QUBRO-/ })).toBeVisible();

      const qrImg = host.getByRole('img', { name: /QR code to join this Qubro session/ });
      await expect(qrImg).toBeVisible({ timeout: 30_000 });
      const src = await qrImg.getAttribute('src');
      expect(src, 'QR img src').toMatch(/^data:image\/png;base64,/);

      // The join URL shown under the QR in the DOM (link href + visible text)…
      const href = await host.locator('a[href*="/join/"]').first().getAttribute('href');
      expect(href, 'join link href').toBeTruthy();
      joinUrl = new URL(href!, 'http://localhost:5173').toString();
      await expect(host.getByText(joinUrl).first()).toBeVisible();
      expect(joinUrl).toMatch(/^http:\/\/192\.168\.1\.100:5173\/join\/[^.]+\..+/);
      expect(joinUrl).not.toContain('localhost');

      // …must be exactly what the QR image encodes (decoded independently).
      const decoded = decodeQrDataUrl(src!);
      expect(decoded, 'QR image must encode the displayed join URL').toBe(joinUrl);

      const tokenPart = joinUrl.split('/join/')[1];
      const dot = tokenPart.indexOf('.');
      sessionId = tokenPart.slice(0, dot);
      joinToken = tokenPart.slice(dot + 1);
      await expect(host.getByTestId('minimum-node-status')).toContainText('0 / 3 online');
      await expect(host.getByRole('button', { name: /Waiting for 3 more node/ })).toBeDisabled();
      log(`session created; QR decoded and matches join URL ${joinUrl.replace(joinToken, '<joinToken>')}; processing locked at 0/3 nodes`);
    });

    await test.step('Steps 7–9: three node browsers open the join URL, consent, register', async () => {
      for (let i = 0; i < 3; i++) {
        const ctx = await browser.newContext({
          viewport: { width: 390, height: 844 },
          isMobile: true,
          hasTouch: true,
          userAgent: MOBILE_UA,
        });
        // Simulated slow phone — creates the mid-processing window.
        await ctx.addInitScript(slowWorkerInitScript(6_000));
        nodeContexts.push(ctx);
        const nodePage = await ctx.newPage();
        nodePages.push(nodePage);
        nodeIssueLogs.push(watchBrowserIssues(nodePage, `node ${i + 1}`));
        await nodePage.goto(localJoinUrl(joinUrl));
        const consent = nodePage.getByRole('button', { name: /Participate in Computing/ });
        await expect(consent).toBeVisible({ timeout: 30_000 });
        await consent.click();
        // Functional gate: the node is registered with the backend.
        await waitFor(`node ${i + 1} registered via API`, async () => {
          const nodes = await getNodes(sessionId, joinToken);
          return nodes.length === i + 1 && nodes.every((n) => n.status !== 'offline') ? nodes : null;
        });
        await expect(nodePage.getByText(/Connected — heartbeat/)).toBeVisible({ timeout: 30_000 });
        log(`node ${i + 1} consented, registered via API, and mobile UI shows Connected`);
      }
    });

    await test.step('TEST 4: all three nodes appear and satisfy the minimum-node gate', async () => {
      await expect(host.getByText(/Active Node Count/)).toBeVisible({ timeout: 30_000 });
      await expect(host.getByText(/3 Devices/)).toBeVisible({ timeout: 30_000 });
      const nodes = await getNodes(sessionId, joinToken);
      expect(nodes).toHaveLength(3);
      expect(nodes.every((n) => n.status !== 'offline')).toBe(true);
      await expect(host.getByTestId('minimum-node-status')).toContainText('3 / 3 online');
      await expect(host.getByText(/Required devices connected/)).toBeVisible();
      await expect(host.getByRole('button', { name: 'Start Processing', exact: true })).toBeEnabled();
      log(`host shows Active Node Count 3 Devices and 3/3 minimum met; API confirms 3 nodes, none offline`);
    });

    let preDisconnect: TaskInfo[] = [];
    await test.step('TEST 5–6: start processing; real tasks distributed and stage progress reflects task state', async () => {
      await host.getByRole('button', { name: 'Start Processing', exact: true }).click();
      await expect(host.getByText('Stage 3 · Processing')).toBeVisible({ timeout: 30_000 });
      await expect(host.getByText('0:45', { exact: true }).first()).toBeVisible();
      await expect(host.getByText(/Initializing model|Analyzing geometry|Generating workload batches|Distributing tasks|Processing geometry/).first()).toBeVisible();
      preDisconnect = await waitFor(
        'work assigned to 3 distinct nodes',
        async () => {
          const tasks = await getTasks(sessionId, joinToken);
          if (tasks.length < 3) return null;
          const active = tasks.filter((t) => t.status === 'assigned' || t.status === 'processing');
          const distinct = new Set(active.map((t) => t.nodeId));
          return distinct.size === 3 ? tasks : null;
        },
        30_000,
        50,
      );
      const active = preDisconnect.filter((t) => t.status === 'assigned' || t.status === 'processing');
      const completed = preDisconnect.filter((t) => t.status === 'completed').length;
      expect(completed, 'must still be mid-processing when we disconnect a node').toBeLessThan(EXPECTED_TASKS);
      log(
        `${preDisconnect.length} tasks created so far; ${active.length} in flight across 3 distinct nodes, ` +
          `${completed} completed at snapshot (mid-processing)`,
      );
    });

    await test.step('Step 15: disconnect one node mid-processing (close its browser)', async () => {
      await nodeContexts[2].close();
      log('node 3 browser closed mid-processing (socket drop, no graceful leave)');
    });

    await test.step('Step 16: its unfinished tasks are reassigned (retryCount increments)', async () => {
      const preAssignedIds = new Set(
        preDisconnect
          .filter((t) => t.status === 'assigned' || t.status === 'processing')
          .map((t) => t.id),
      );
      // The disconnected node may finish its snapshot task and take a
      // fresh one before the socket drop lands, so the requeued task is
      // not necessarily in the snapshot set — any retryCount >= 1 here
      // can only come from the disconnect (no invalid results in this run).
      const reassigned = await waitFor(
        'an unfinished task of the disconnected node to be requeued (retryCount >= 1)',
        async () => {
          const tasks = await getTasks(sessionId, joinToken);
          const hit = tasks.filter((t) => t.retryCount >= 1);
          return hit.length > 0 ? hit : null;
        },
        30_000,
        100,
      );
      log(
        `${reassigned.length} unfinished task(s) from the disconnected node requeued ` +
          `(retryCounts: ${reassigned.map((t) => t.retryCount).join(', ')})`,
      );
    });

    await test.step('TEST 7–8: remaining nodes finish, reveal runs, interactive 3D appears within 1e-5', async () => {
      // Completion auto-opens Stage 4 reconstruction on Results.
      await host.waitForURL(/tab=results/, { timeout: 60_000 });
      const viewer = host.getByTestId('reconstruction-viewer');
      await expect(viewer).toBeVisible({ timeout: 30_000 });
      await expect(viewer.locator('canvas')).toBeVisible({ timeout: 30_000 });
      await expect
        .poll(async () => viewer.getAttribute('data-reveal-state'), { timeout: 30_000 })
        .toBe('interactive');
      await expect(host.getByText('Stage 5 · Interactive 3D Viewer')).toBeVisible();

      const diffAlert = host.getByText(/Distributed vs local: max diff/);
      await expect(diffAlert).toBeVisible({ timeout: 30_000 });
      const diffText = await diffAlert.innerText();
      const m = diffText.match(/max diff\s+([0-9.eE+-]+)/);
      expect(m, `could not parse max diff from "${diffText}"`).not.toBeNull();
      const maxDiff = Number(m![1]);
      expect(maxDiff, 'distributed vs local max diff must be within 1e-5').toBeLessThanOrEqual(1e-5);
      await expect(diffAlert).toContainText(/within (1e-5 )?tolerance/);
      log(`host reconstructed output; displayed distributed-vs-local max diff = ${maxDiff} (tolerance 1e-5)`);

      // Independent verification via the API, not just the UI.
      const tasks = await getTasks(sessionId, joinToken);
      expect(tasks).toHaveLength(EXPECTED_TASKS);
      expect(tasks.every((t) => t.status === 'completed')).toBe(true);
      const retried = tasks.filter((t) => t.retryCount >= 1);
      expect(retried.length).toBeGreaterThanOrEqual(1);
      const nodes = await getNodes(sessionId, joinToken);
      const offline = nodes.filter((n) => n.status === 'offline');
      const online = nodes.filter((n) => n.status !== 'offline');
      expect(
        retried.every((t) => t.nodeId !== offline[0]?.id),
        'reassigned task(s) completed by a remaining node, not the disconnected one',
      ).toBe(true);
      expect(offline, 'exactly the disconnected node is offline').toHaveLength(1);
      expect(online).toHaveLength(2);
      expect(
        online.every((n) => n.tasksCompleted > 0),
        'both remaining nodes actually executed tasks',
      ).toBe(true);
      expect(nodes.reduce((s, n) => s + n.tasksCompleted, 0)).toBe(EXPECTED_TASKS);
      log(
        `API final state: ${EXPECTED_TASKS}/${EXPECTED_TASKS} tasks completed, ` +
          `${retried.length} via reassignment; nodes: ` +
          nodes.map((n) => `${n.status}/done=${n.tasksCompleted}/failed=${n.tasksFailed}`).join(' '),
      );
    });

    await test.step('TEST 9–13: scale/rotation/position update immediately, reset works, repeated edits stay in sync', async () => {
      const viewer = host.getByTestId('reconstruction-viewer');
      const urlBefore = host.url();
      const before = await viewer.screenshot();
      await host.getByLabel('Scale X', { exact: true }).fill('1.4');
      await host.getByLabel('Scale Y', { exact: true }).fill('0.8');
      await host.getByLabel('Scale Z', { exact: true }).fill('1.2');
      await host.waitForTimeout(300);
      const afterScale = await viewer.screenshot();
      expect(afterScale.equals(before), 'scale changes must change rendered pixels immediately').toBe(false);

      await host.getByLabel('Rotation X (°)', { exact: true }).fill('15');
      await host.getByLabel('Rotation Y (°)', { exact: true }).fill('-25');
      await host.getByLabel('Rotation Z (°)', { exact: true }).fill('10');
      await host.getByLabel('Position X', { exact: true }).fill('0.25');
      await host.getByLabel('Position Y', { exact: true }).fill('-0.15');
      await host.getByLabel('Position Z', { exact: true }).fill('0.1');
      await expect(host.getByLabel('Rotation Y (°)', { exact: true })).toHaveValue('-25');
      await expect(host.getByLabel('Position X', { exact: true })).toHaveValue('0.25');

      for (let i = 0; i < 5; i += 1) {
        await host.getByLabel('Scale X', { exact: true }).fill(String(1 + i / 10));
        await host.getByLabel('Rotation Z (°)', { exact: true }).fill(String(i * 5));
      }
      await expect(viewer).toHaveAttribute('data-reveal-state', 'interactive');
      expect(host.url()).toBe(urlBefore);

      await host.getByRole('button', { name: 'Reset all', exact: true }).click();
      await expect(host.getByLabel('Scale X', { exact: true })).toHaveValue('1');
      await expect(host.getByLabel('Scale Y', { exact: true })).toHaveValue('1');
      await expect(host.getByLabel('Rotation X (°)', { exact: true })).toHaveValue('0');
      await expect(host.getByLabel('Position X', { exact: true })).toHaveValue('0');
      log('scale X/Y/Z changed rendered pixels; rotation/position inputs stayed synchronized; repeated edits caused no reload; Reset all restored defaults');
    });

    hostIssues.assertClean();
    // Node 3 was deliberately closed mid-processing; assert the two
    // remaining node browsers stayed clean.
    nodeIssueLogs[0]?.assertClean();
    nodeIssueLogs[1]?.assertClean();
    log('host and remaining node browsers had no console/page/request/HTTP errors');
    await testInfo.attach('host-final.png', {
      body: await host.screenshot(),
      contentType: 'image/png',
    });
  } finally {
    for (const s of evidence) testInfo.annotations.push({ type: '§20-evidence', description: s });
    for (const ctx of nodeContexts) await ctx.close().catch(() => undefined);
  }
});
