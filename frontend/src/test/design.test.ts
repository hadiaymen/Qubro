import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { NodeInfo, TaskInfo } from '@qubro/shared';
import {
  overallThroughput, throughputSeries, workloadByNode, workloadDistribution,
} from '../components/dashboard/Charts';
import { clampDivider } from '../components/models/CompareViewer';

function task(patch: Partial<TaskInfo>): TaskInfo {
  return {
    id: 't1', sessionId: 's1', nodeId: 'n1', operation: 'vertex-transform',
    vertexOffset: 0, vertexCount: 1000, status: 'completed', retryCount: 0,
    createdAt: '2026-12-17T10:00:00.000Z', completedAt: '2026-12-17T10:00:05.000Z',
    ...patch,
  };
}

describe('dashboard charts derive from real task state only', () => {
  it('empty task list yields empty series (honest empty state, no fake numbers)', () => {
    expect(throughputSeries([])).toEqual([]);
    expect(workloadDistribution([])).toEqual([]);
    expect(overallThroughput([])).toBe(0);
    expect(workloadByNode([], [])).toEqual([]);
  });

  it('throughput buckets completed vertices into vertices/sec', () => {
    const tasks = [
      task({ id: 'a', vertexCount: 5000, completedAt: '2026-12-17T10:00:00.000Z' }),
      task({ id: 'b', vertexCount: 10000, completedAt: '2026-12-17T10:00:07.000Z' }),
      task({ id: 'c', status: 'pending', completedAt: null, vertexCount: 99999 }),
    ];
    const series = throughputSeries(tasks, 5);
    expect(series).toHaveLength(2);
    expect(series[0]).toEqual({ t: '+0s', verticesPerSec: 1000, cumulative: 5000 });
    expect(series[1]).toEqual({ t: '+5s', verticesPerSec: 2000, cumulative: 15000 });
    expect(overallThroughput(tasks)).toBe(Math.round(15000 / 7));
  });

  it('workload distribution groups vertices by status with the export zinc palette', () => {
    const slices = workloadDistribution([
      task({ id: 'a', status: 'completed', vertexCount: 300 }),
      task({ id: 'b', status: 'pending', vertexCount: 100, completedAt: null }),
      task({ id: 'c', status: 'requeued', vertexCount: 50, completedAt: null }),
    ]);
    expect(slices).toEqual([
      { name: 'Completed', value: 300, color: '#18181B' },
      { name: 'Pending', value: 100, color: '#A1A1AA' },
      { name: 'Requeued', value: 50, color: '#D4D4D8' },
    ]);
  });

  it('per-node contribution counts completed vertices only', () => {
    const nodes = [{ id: 'n1', deviceLabel: 'Phone A' }] as NodeInfo[];
    const rows = workloadByNode(
      [task({ id: 'a', vertexCount: 200 }), task({ id: 'b', vertexCount: 300 }), task({ id: 'c', status: 'failed', vertexCount: 999 })],
      nodes,
    );
    expect(rows).toEqual([{ nodeId: 'n1', node: 'Phone A', vertices: 500, tasks: 2 }]);
  });
});

describe('binding palette tokens (zip export / design/ZIP-EXPORT-DESIGN.md)', () => {
  it('index.css carries the exact light-zinc export tokens and fonts', () => {
    const css = readFileSync(join(process.cwd(), 'src/styles/index.css'), 'utf8').toLowerCase();
    for (const token of [
      '--color-primary: #18181b',
      '--color-on-primary: #ffffff',
      '--color-primary-container: #e4e4e7',
      '--color-secondary: #52525b',
      '--color-secondary-container: #f4f4f5',
      '--color-surface: #fafafa',
      '--color-surface-container-low: #f4f4f5',
      '--color-surface-container: #ffffff',
      '--color-surface-container-high: #e4e4e7',
      '--color-on-surface: #18181b',
      '--color-on-surface-variant: #52525b',
      '--color-outline: #71717a',
      '--color-outline-variant: #e4e4e7',
      '--color-status-connected: #18181b',
      '--color-status-processing: #3f3f46',
      '--color-status-idle: #71717a',
      '--color-error: #27272a',
      '--color-error-container: #e4e4e7',
      '--radius-sm: 6px',
      '--radius-md: 10px',
      '--radius-lg: 12px',
      '--radius-xl: 16px',
      '--spacing-gutter-md: 16px',
      '--spacing-gutter-lg: 24px',
      '--spacing-page-margin: 24px',
      '--text-display-lg: 36px',
      '--text-headline-lg: 24px',
      '--text-title-sm: 15px',
      '--text-body-md: 14px',
      '--text-mono-md: 13px',
    ]) {
      expect(css).toContain(token);
    }
    for (const weight of [400, 500, 600]) expect(css).toContain(`@fontsource/inter/${weight}.css`);
    expect(css).not.toContain('fonts.googleapis.com');
    for (const weight of [400, 500]) expect(css).toContain(`@fontsource/spline-sans-mono/${weight}.css`);
    expect(css).toContain('"spline sans mono"');
    // No leftover dark-charcoal or violet/teal palettes, no old mono font.
    for (const stale of ['#252525', '#303030', '#383838', '#454545', '#f0f0f0', '#f5f5f5', '#080b12', '#8b7cff', '#45d6c5', 'source code pro']) {
      expect(css).not.toContain(stale);
    }
  });
});

describe('before/after divider', () => {
  it('clamps to 2–98% so both sides stay inspectable', () => {
    expect(clampDivider(-10)).toBe(2);
    expect(clampDivider(50)).toBe(50);
    expect(clampDivider(140)).toBe(98);
  });
});
