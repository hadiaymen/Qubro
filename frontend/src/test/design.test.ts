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

  it('workload distribution groups vertices by status with the binding monochrome palette', () => {
    const slices = workloadDistribution([
      task({ id: 'a', status: 'completed', vertexCount: 300 }),
      task({ id: 'b', status: 'pending', vertexCount: 100, completedAt: null }),
      task({ id: 'c', status: 'requeued', vertexCount: 50, completedAt: null }),
    ]);
    expect(slices).toEqual([
      { name: 'Completed', value: 300, color: '#EEEEEE' },
      { name: 'Pending', value: 100, color: '#686868' },
      { name: 'Requeued', value: 50, color: '#D5D5D5' },
    ]);
  });

  it('per-node contribution counts completed vertices only', () => {
    const nodes = [{ id: 'n1', deviceLabel: 'Phone A' }] as NodeInfo[];
    const rows = workloadByNode(
      [task({ id: 'a', vertexCount: 200 }), task({ id: 'b', vertexCount: 300 }), task({ id: 'c', status: 'failed', vertexCount: 999 })],
      nodes,
    );
    expect(rows).toEqual([{ node: 'Phone A', vertices: 500, tasks: 2 }]);
  });
});

describe('binding palette tokens (SPEC-V2 / Stitch 5004728373382669745)', () => {
  it('index.css carries the exact v2 charcoal tokens', () => {
    const css = readFileSync(join(process.cwd(), 'src/styles/index.css'), 'utf8').toLowerCase();
    for (const token of [
      '--color-main-bg: #252525',
      '--color-primary-panel: #303030',
      '--color-secondary-panel: #383838',
      '--color-panel-highlight: #454545',
      '--color-primary-border: #f0f0f0',
      '--color-secondary-border: #d5d5d5',
      '--color-primary-text: #f5f5f5',
      '--color-secondary-text: #b8b8b8',
      '--color-muted-text: #858585',
    ]) {
      expect(css).toContain(token);
    }
    // No leftover violet/teal spec-v1 palette.
    expect(css).not.toContain('#080b12');
    expect(css).not.toContain('#8b7cff');
    expect(css).not.toContain('#45d6c5');
  });
});

describe('before/after divider', () => {
  it('clamps to 2–98% so both sides stay inspectable', () => {
    expect(clampDivider(-10)).toBe(2);
    expect(clampDivider(50)).toBe(50);
    expect(clampDivider(140)).toBe(98);
  });
});
