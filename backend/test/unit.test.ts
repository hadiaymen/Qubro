import { describe, expect, it } from 'vitest';
import {
  checksumVertices,
  float32ToBase64,
  transformVertices,
  RESOURCE_LIMITS,
  type TaskPayload,
} from '@qubro/shared';
import { generateSessionCode, generateToken, hashToken, verifyToken } from '../src/utils/tokens.js';
import {
  nodeCanAccept,
  pickNodeForTask,
  scoreNode,
  type NodeCandidate,
} from '../src/services/scheduler.js';
import { ValidatorService } from '../src/services/validator.js';
import { makeVertices, scaleTransform, testCapabilities } from './helpers.js';

function candidate(overrides: Partial<NodeCandidate> = {}): NodeCandidate {
  return {
    nodeId: 'node-1',
    capabilities: { ...testCapabilities },
    status: 'online',
    activeTasks: 0,
    verticesInFlight: 0,
    tasksCompleted: 0,
    tasksFailed: 0,
    latencyMs: null,
    hasSocket: true,
    ...overrides,
  };
}

describe('token handling', () => {
  it('generates 256-bit random tokens that differ each time', () => {
    const a = generateToken();
    const b = generateToken();
    expect(a).not.toBe(b);
    // 32 bytes base64url = 43 chars
    expect(a.length).toBe(43);
  });

  it('hashes tokens with SHA-256 and never stores the raw token', () => {
    const token = generateToken();
    const hash = hashToken(token);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).not.toBe(token);
    expect(hashToken(token)).toBe(hash);
  });

  it('verifies the right token and rejects wrong/empty tokens', () => {
    const token = generateToken();
    const hash = hashToken(token);
    expect(verifyToken(token, hash)).toBe(true);
    expect(verifyToken(generateToken(), hash)).toBe(false);
    expect(verifyToken('', hash)).toBe(false);
    expect(verifyToken(token, 'not-a-hash')).toBe(false);
  });

  it('generates QUBRO-xxxxx session codes', () => {
    for (let i = 0; i < 20; i++) {
      expect(generateSessionCode()).toMatch(/^QUBRO-\d{5}$/);
    }
  });
});

describe('scheduler scoring', () => {
  it('prefers a Web Worker capable node over one without', () => {
    const capable = candidate({ nodeId: 'a' });
    const incapable = candidate({
      nodeId: 'b',
      capabilities: { ...testCapabilities, webWorker: false },
    });
    expect(scoreNode(capable)).toBeGreaterThan(scoreNode(incapable));
    expect(pickNodeForTask([incapable, capable], 100, 'balanced')?.nodeId).toBe('a');
    expect(pickNodeForTask([incapable], 100, 'balanced')).toBeNull();
  });

  it('prefers the node with fewest active tasks', () => {
    const busy = candidate({ nodeId: 'busy', activeTasks: 1, verticesInFlight: 100 });
    const idle = candidate({ nodeId: 'idle', activeTasks: 0 });
    expect(pickNodeForTask([busy, idle], 100, 'balanced')?.nodeId).toBe('idle');
  });

  it('prefers lower latency and better success history', () => {
    const slow = candidate({ nodeId: 'slow', latencyMs: 800 });
    const fast = candidate({ nodeId: 'fast', latencyMs: 20 });
    expect(pickNodeForTask([slow, fast], 100, 'balanced')?.nodeId).toBe('fast');

    const flaky = candidate({ nodeId: 'flaky', tasksCompleted: 1, tasksFailed: 9 });
    const solid = candidate({ nodeId: 'solid', tasksCompleted: 9, tasksFailed: 1 });
    expect(pickNodeForTask([flaky, solid], 100, 'balanced')?.nodeId).toBe('solid');
  });

  it('penalises a nearly-flat unplugged battery', () => {
    const lowBattery = candidate({
      nodeId: 'low',
      capabilities: { ...testCapabilities, batteryLevel: 0.1, batteryCharging: false },
    });
    const charged = candidate({ nodeId: 'charged' });
    expect(scoreNode(lowBattery)).toBeLessThan(scoreNode(charged));
  });

  it('never picks an offline node or an excluded node', () => {
    const offline = candidate({ nodeId: 'off', status: 'offline' });
    const online = candidate({ nodeId: 'on' });
    expect(pickNodeForTask([offline, online], 100, 'balanced')?.nodeId).toBe('on');
    expect(pickNodeForTask([online], 100, 'balanced', new Set(['on']))).toBeNull();
  });
});

describe('resource-mode limits (shared RESOURCE_LIMITS)', () => {
  it('matches the locked limits: Low 1/2000, Balanced 2/8000, High 4/20000', () => {
    expect(RESOURCE_LIMITS.low).toEqual({
      maxConcurrentTasksPerNode: 1,
      maxVerticesInFlightPerNode: 2000,
    });
    expect(RESOURCE_LIMITS.balanced).toEqual({
      maxConcurrentTasksPerNode: 2,
      maxVerticesInFlightPerNode: 8000,
    });
    expect(RESOURCE_LIMITS.high).toEqual({
      maxConcurrentTasksPerNode: 4,
      maxVerticesInFlightPerNode: 20000,
    });
  });

  it('enforces concurrent-task caps per mode', () => {
    expect(nodeCanAccept(candidate({ activeTasks: 1 }), 100, 'low')).toBe(false);
    expect(nodeCanAccept(candidate({ activeTasks: 1 }), 100, 'balanced')).toBe(true);
    expect(nodeCanAccept(candidate({ activeTasks: 2 }), 100, 'balanced')).toBe(false);
    expect(nodeCanAccept(candidate({ activeTasks: 3 }), 100, 'high')).toBe(true);
    expect(nodeCanAccept(candidate({ activeTasks: 4 }), 100, 'high')).toBe(false);
  });

  it('enforces vertices-in-flight caps per mode', () => {
    const loaded = candidate({ activeTasks: 1, verticesInFlight: 7000 });
    expect(nodeCanAccept(loaded, 2000, 'balanced')).toBe(false); // 9000 > 8000
    expect(nodeCanAccept(loaded, 1000, 'balanced')).toBe(true); // 8000 = cap
    expect(nodeCanAccept(loaded, 2000, 'high')).toBe(true);
  });

  it('lets an oversized task run on an idle node (otherwise it could never run)', () => {
    expect(nodeCanAccept(candidate({ activeTasks: 0 }), 5000, 'low')).toBe(true);
  });
});

describe('result validation wiring (shared validateTaskResult)', () => {
  const validator = new ValidatorService();
  const input = makeVertices(64);
  const task: TaskPayload = {
    taskId: 'task-1',
    sessionId: 'session-1',
    operation: 'vertex-transform',
    vertexOffset: 0,
    vertexCount: 64,
    transform: scaleTransform,
    data: float32ToBase64(input),
  };

  it('accepts a correct result', async () => {
    const output = transformVertices(input, scaleTransform);
    const result = await validator.validate(task, {
      taskId: 'task-1',
      sessionId: 'session-1',
      nodeId: 'node-1',
      vertexCount: 64,
      checksum: await checksumVertices(output),
      data: float32ToBase64(output),
    });
    expect(result.ok).toBe(true);
  });

  it('rejects a wrong checksum', async () => {
    const output = transformVertices(input, scaleTransform);
    const result = await validator.validate(task, {
      taskId: 'task-1',
      sessionId: 'session-1',
      nodeId: 'node-1',
      vertexCount: 64,
      checksum: '0'.repeat(64),
      data: float32ToBase64(output),
    });
    expect(result.ok).toBe(false);
  });

  it('rejects wrong vertex count and wrong session', async () => {
    const output = transformVertices(input, scaleTransform);
    const base = {
      taskId: 'task-1',
      sessionId: 'session-1',
      nodeId: 'node-1',
      vertexCount: 64,
      checksum: await checksumVertices(output),
      data: float32ToBase64(output),
    };
    expect((await validator.validate(task, { ...base, vertexCount: 63 })).ok).toBe(false);
    expect((await validator.validate(task, { ...base, sessionId: 'other' })).ok).toBe(false);
  });

  it('rejects a result whose math is wrong even with a matching checksum', async () => {
    const wrong = transformVertices(input, { type: 'scale', scale: [9, 9, 9] });
    const result = await validator.validate(task, {
      taskId: 'task-1',
      sessionId: 'session-1',
      nodeId: 'node-1',
      vertexCount: 64,
      checksum: await checksumVertices(wrong),
      data: float32ToBase64(wrong),
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toMatch(/spot-check/);
  });
});
