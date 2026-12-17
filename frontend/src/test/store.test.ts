import { describe, it, expect, beforeEach } from 'vitest';
import { useQubro } from '../store/qubro';
import type { NodeInfo, SessionInfo, TaskInfo } from '@qubro/shared';

const node = (id: string, label: string): NodeInfo => ({
  id,
  sessionId: 'sess-1',
  deviceLabel: label,
  deviceInfo: null,
  capabilities: { webWorker: true, webAssembly: true, webGpu: false, hardwareConcurrency: 8, deviceMemoryGb: 4, batteryLevel: 0.8, batteryCharging: false, online: true },
  status: 'online',
  tasksCompleted: 0,
  tasksFailed: 0,
  lastHeartbeat: new Date().toISOString(),
  joinedAt: new Date().toISOString(),
});

const task = (id: string, status: TaskInfo['status']): TaskInfo => ({
  id, sessionId: 'sess-1', nodeId: null, operation: 'vertex-transform',
  vertexOffset: 0, vertexCount: 10, status, retryCount: 0,
  createdAt: new Date().toISOString(), completedAt: null,
});

describe('Zustand store transitions', () => {
  beforeEach(() => {
    useQubro.setState({ nodes: [], tasks: [], activity: [], session: null, sessionId: null, joinToken: null, joinUrl: null, hostToken: null, results: {}, taskPayloads: {}, workflowSettings: { minimumNodes: 1, preparationSeconds: 45 }, modelTransform: { scale: { x: 1, y: 1, z: 1 }, rotation: { x: 0, y: 0, z: 0 }, position: { x: 0, y: 0, z: 0 }, uniformScale: false }, reconstructionRevealComplete: false });
  });

  it('upserts nodes without duplicates', () => {
    const s = useQubro.getState();
    s.upsertNode(node('n1', 'Phone A'));
    s.upsertNode(node('n1', 'Phone A (renamed)'));
    s.upsertNode(node('n2', 'Phone B'));
    expect(useQubro.getState().nodes).toHaveLength(2);
    expect(useQubro.getState().nodes[0].deviceLabel).toBe('Phone A (renamed)');
  });

  it('removes a node on disconnect', () => {
    const s = useQubro.getState();
    s.upsertNode(node('n1', 'Phone A'));
    s.removeNode('n1');
    expect(useQubro.getState().nodes).toHaveLength(0);
  });

  it('upserts tasks and tracks status transitions', () => {
    const s = useQubro.getState();
    s.upsertTask(task('t1', 'pending'));
    s.upsertTask(task('t1', 'processing'));
    s.upsertTask(task('t1', 'completed'));
    expect(useQubro.getState().tasks).toHaveLength(1);
    expect(useQubro.getState().tasks[0].status).toBe('completed');
  });

  it('records activity newest-first, capped at 100', () => {
    const s = useQubro.getState();
    for (let i = 0; i < 105; i++) s.addActivity('test', `event ${i}`);
    const a = useQubro.getState().activity;
    expect(a).toHaveLength(100);
    expect(a[0].message).toBe('event 104');
  });

  it('stores a result and resets with the session', () => {
    const s = useQubro.getState();
    s.addResult({ taskId: 't1', sessionId: 'sess-1', nodeId: 'n1', vertexCount: 1, checksum: 'abc', data: 'AAAA' });
    expect(useQubro.getState().results['t1']).toBeDefined();
    s.resetSession();
    expect(useQubro.getState().results).toEqual({});
    expect(useQubro.getState().nodes).toEqual([]);
  });

  it('ending a session clears tokens and session-scoped state (no stale QR/nodes)', () => {
    const s = useQubro.getState();
    const session = { id: 'sess-1', code: 'ABC123' } as SessionInfo;
    s.setSession(session, 'join-tok', 'host-tok', 'https://qubro.vercel.app/join/sess-1.join-tok');
    s.upsertNode(node('n1', 'Phone A'));
    s.upsertTask(task('t1', 'completed'));
    s.addResult({ taskId: 't1', sessionId: 'sess-1', nodeId: 'n1', vertexCount: 1, checksum: 'abc', data: 'AAAA' });
    useQubro.getState().setSession(null, null);
    const after = useQubro.getState();
    expect(after.session).toBeNull();
    expect(after.joinToken).toBeNull();
    expect(after.joinUrl).toBeNull();
    expect(after.sessionId).toBeNull();
    expect(after.hostToken).toBeNull();
    expect(after.nodes).toEqual([]);
    expect(after.tasks).toEqual([]);
    expect(after.results).toEqual({});
    expect(after.taskPayloads).toEqual({});
  });

  it('a new session does not inherit the previous session state', () => {
    const s = useQubro.getState();
    s.setSession({ id: 'sess-1', code: 'AAA111' } as SessionInfo, 'join-1', 'host-1');
    s.upsertNode(node('n1', 'Phone A'));
    s.upsertTask(task('t1', 'completed'));
    useQubro.getState().setSession({ id: 'sess-2', code: 'BBB222' } as SessionInfo, 'join-2', 'host-2');
    const after = useQubro.getState();
    expect(after.session?.id).toBe('sess-2');
    expect(after.joinToken).toBe('join-2');
    expect(after.nodes).toEqual([]);
    expect(after.tasks).toEqual([]);
    // Same-session refetch preserves state and tokens.
    after.upsertNode(node('n2', 'Phone B'));
    useQubro.getState().setSession({ id: 'sess-2', code: 'BBB222' } as SessionInfo, 'join-2');
    expect(useQubro.getState().nodes).toHaveLength(1);
    expect(useQubro.getState().hostToken).toBe('host-2');
  });

  it('resource mode changes are stored', () => {
    useQubro.getState().setResourceMode('high');
    expect(useQubro.getState().resourceMode).toBe('high');
  });
});


describe('QUBRO v5 workflow store state', () => {
  it('normalizes workflow settings and resets model transform', () => {
    const s = useQubro.getState();
    s.setWorkflowSettings({ minimumNodes: 3, preparationSeconds: 60 });
    expect(useQubro.getState().workflowSettings).toEqual({ minimumNodes: 3, preparationSeconds: 60 });
    s.setWorkflowSettings({ minimumNodes: 0, preparationSeconds: 999 });
    expect(useQubro.getState().workflowSettings).toEqual({ minimumNodes: 1, preparationSeconds: 300 });
    s.setModelTransform({
      scale: { x: 2, y: 1, z: 1 },
      rotation: { x: 0, y: 45, z: 0 },
      position: { x: 1, y: 0, z: 0 },
      uniformScale: false,
    });
    expect(useQubro.getState().modelTransform.scale.x).toBe(2);
    useQubro.getState().resetModelTransform();
    expect(useQubro.getState().modelTransform).toEqual({
      scale: { x: 1, y: 1, z: 1 },
      rotation: { x: 0, y: 0, z: 0 },
      position: { x: 0, y: 0, z: 0 },
      uniformScale: false,
    });
  });
});
