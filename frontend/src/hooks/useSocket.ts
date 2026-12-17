import { useEffect } from 'react';
import { getSocket, onSocketStatus, type SocketAuth } from '../services/socket';
import { useQubro } from '../store/qubro';
import { SocketEvents } from '@qubro/shared';
import type { NodeInfo, TaskInfo, TaskResult, SessionInfo } from '@qubro/shared';

/**
 * Connects the shared Socket.IO client with the given auth and feeds the
 * backend's wrapped event payloads into the Zustand store.
 * - node:joined   { node } — only after socket + initial heartbeat
 * - node:updated  { node }
 * - node:left     { nodeId, node?, reason, requeuedTasks }
 *   disconnect keeps an offline card; explicit removal deletes the card.
 * - task:assigned/task:progress { task }
 * - task:completed { task, result }
 * - task:failed { task, reason }
 * - session:ended { sessionId, reason } | { session }
 */
export function useSocketFeed(auth?: SocketAuth) {
  const setSocketStatus = useQubro((s) => s.setSocketStatus);
  const upsertNode = useQubro((s) => s.upsertNode);
  const removeNode = useQubro((s) => s.removeNode);
  const upsertTask = useQubro((s) => s.upsertTask);
  const addActivity = useQubro((s) => s.addActivity);
  const addResult = useQubro((s) => s.addResult);
  const authKey = auth ? JSON.stringify(auth) : '';

  useEffect(() => {
    const unsub = onSocketStatus(setSocketStatus);
    if (!auth) return unsub;
    const socket = getSocket(auth as SocketAuth);
    const onNodeJoined = (p: { node: NodeInfo }) => {
      if (!p.node?.id) return;
      const alreadyOnline = useQubro.getState().nodes.some(
        (n) => n.id === p.node.id && n.status !== 'offline',
      );
      upsertNode(p.node);
      if (!alreadyOnline) addActivity('node:joined', `Node joined: ${p.node.deviceLabel}`);
    };
    const onNodeUpdated = (p: { node: NodeInfo }) => {
      if (p.node?.id) upsertNode(p.node);
    };
    const onNodeLeft = (p: { nodeId: string; node?: NodeInfo | null; reason?: string; requeuedTasks?: number }) => {
      if (p.reason === 'removed') {
        removeNode(p.nodeId);
      } else if (p.node) {
        upsertNode({ ...p.node, status: 'offline' });
      } else {
        const existing = useQubro.getState().nodes.find((n) => n.id === p.nodeId);
        if (existing) upsertNode({ ...existing, status: 'offline' });
      }
      addActivity(
        'node:left',
        `Node ${p.reason === 'removed' ? 'removed' : 'disconnected'}${p.requeuedTasks ? ` — ${p.requeuedTasks} task(s) requeued` : ''}`,
      );
    };
    const onTask = (p: { task?: TaskInfo }) => {
      if (p.task?.id) upsertTask(p.task);
    };
    const onCompleted = (p: { task: TaskInfo; result: TaskResult }) => {
      upsertTask(p.task);
      addResult(p.result);
      addActivity('task:completed', `Task ${p.task.id.slice(0, 12)}… completed by node ${p.result.nodeId.slice(0, 8)}…`);
    };
    const onFailed = (p: { task: TaskInfo; reason?: string }) => {
      upsertTask(p.task);
      addActivity('task:failed', `Task ${p.task.id.slice(0, 12)}… failed${p.reason ? `: ${p.reason}` : ''}`);
    };
    const onSessionEnded = (p: { session?: SessionInfo; sessionId?: string; reason?: string }) => {
      const state = useQubro.getState();
      if (state.session && (!p.sessionId || p.sessionId === state.session.id)) {
        state.setSession({ ...state.session, status: p.reason === 'expired' ? 'expired' : 'ended' });
      }
      addActivity('session:ended', `Session ${p.session?.code ?? p.sessionId ?? ''} ended`);
    };
    const onSessionStopped = (p: { cancelledTasks?: number }) => {
      addActivity('session:stopped', `Computation stopped${p.cancelledTasks ? ` — ${p.cancelledTasks} task(s) cancelled` : ''}`);
    };
    socket.on(SocketEvents.nodeJoined, onNodeJoined);
    socket.on(SocketEvents.nodeUpdated, onNodeUpdated);
    socket.on(SocketEvents.nodeLeft, onNodeLeft);
    socket.on(SocketEvents.taskAssigned, onTask);
    socket.on(SocketEvents.taskProgress, onTask);
    socket.on(SocketEvents.taskCompleted, onCompleted);
    socket.on(SocketEvents.taskFailed, onFailed);
    socket.on(SocketEvents.sessionEnded, onSessionEnded);
    socket.on(SocketEvents.sessionStopped, onSessionStopped);
    return () => {
      unsub();
      socket.off(SocketEvents.nodeJoined, onNodeJoined);
      socket.off(SocketEvents.nodeUpdated, onNodeUpdated);
      socket.off(SocketEvents.nodeLeft, onNodeLeft);
      socket.off(SocketEvents.taskAssigned, onTask);
      socket.off(SocketEvents.taskProgress, onTask);
      socket.off(SocketEvents.taskCompleted, onCompleted);
      socket.off(SocketEvents.taskFailed, onFailed);
      socket.off(SocketEvents.sessionEnded, onSessionEnded);
      socket.off(SocketEvents.sessionStopped, onSessionStopped);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authKey, setSocketStatus, upsertNode, removeNode, upsertTask, addActivity, addResult]);
}
