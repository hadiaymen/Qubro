import { describe, expect, it } from 'vitest';
import type { TaskInfo } from '@qubro/shared';
import {
  deriveProcessingProgress,
  formatCountdown,
  normalizeWorkflowSettings,
} from '../lib/workflow';

const task = (id: string, status: TaskInfo['status']): TaskInfo => ({
  id,
  sessionId: 'sess-1',
  nodeId: status === 'pending' ? null : 'node-1',
  operation: 'vertex-transform',
  vertexOffset: 0,
  vertexCount: 10,
  status,
  retryCount: 0,
  createdAt: new Date().toISOString(),
  completedAt: status === 'completed' ? new Date().toISOString() : null,
});

describe('QUBRO v5 workflow settings', () => {
  it('defaults to one required node and a 45-second preparation target', () => {
    expect(normalizeWorkflowSettings(undefined)).toEqual({
      minimumNodes: 1,
      preparationSeconds: 45,
    });
  });

  it('clamps configurable values to supported ranges', () => {
    expect(normalizeWorkflowSettings({ minimumNodes: 0, preparationSeconds: -1 })).toEqual({
      minimumNodes: 1,
      preparationSeconds: 0,
    });
    expect(normalizeWorkflowSettings({ minimumNodes: 99, preparationSeconds: 999 })).toEqual({
      minimumNodes: 20,
      preparationSeconds: 300,
    });
  });
});

describe('processing stage derivation', () => {
  it('advances from actual task completion, not a timer', () => {
    expect(
      deriveProcessingProgress({
        localStage: 'processing',
        tasks: [task('a', 'processing'), task('b', 'assigned')],
      }).stage,
    ).toBe('processing');
    const collecting = deriveProcessingProgress({
      localStage: 'processing',
      tasks: [task('a', 'completed'), task('b', 'processing')],
    });
    expect(collecting.stage).toBe('collecting');
    expect(collecting.percent).toBe(55);
    expect(
      deriveProcessingProgress({
        localStage: 'validating',
        tasks: [task('a', 'completed'), task('b', 'completed')],
        collectedResultCount: 2,
      }).stage,
    ).toBe('validating');
  });

  it('only reports complete after reconstruction is ready', () => {
    const tasks = [task('a', 'completed')];
    expect(
      deriveProcessingProgress({ localStage: 'preparing', tasks, collectedResultCount: 1 }).percent,
    ).toBeLessThan(100);
    expect(
      deriveProcessingProgress({
        localStage: 'preparing',
        tasks,
        collectedResultCount: 1,
        reconstructionReady: true,
      }),
    ).toMatchObject({ stage: 'complete', percent: 100 });
  });

  it('formats countdown and overtime distinctly', () => {
    expect(formatCountdown(45)).toBe('0:45');
    expect(formatCountdown(75)).toBe('1:15');
    expect(formatCountdown(-5)).toBe('+0:05');
  });
});
