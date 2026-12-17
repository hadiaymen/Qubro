import { useEffect } from 'react';
import { getSocket, onSocketStatus, type SocketAuth } from '../services/socket';
import { useQubro } from '../store/qubro';
import { SocketEvents } from '@qubro/shared';
import type { NodeInfo, TaskInfo, TaskResult, SessionInfo } from '@qubro/shared';

/**
 * Connects the shared Socket.IO client with the given auth and feeds the
 * backend's (wrapped) event payloads into the Zustand store.
 * - node:joined   { node }
 * - node:left     { nodeId, reason, requeuedTasks }
 * - task:assigned { task, deadline }  (also task:progress { task })
 * - task:completed { task, result }   <- result data rides here for the host
 * - task:failed   { task, reason }
 * - session:ended { sessionId, reason } | { session }
 * No-op when no auth is supplied (e.g. landing page before any session).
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
      upsertNode(p.node);
      addActivity('node:joined', `Node joined: ${p.node.deviceLabel}`);
    };
    const onNodeLeft = (p: { nodeId: string; requeuedTasks?: number }) => {
      removeNode(p.nodeId);
      addActivity('node:left', `Node left${p.requeuedTasks ? ` — ${p.requeuedTasks} task(s) requeued` : ''}`);
    };
    const onTask = (p: { task: TaskInfo }) => upsertTask(p.task);
    const onCompleted = (p: { task: TaskInfo; result: TaskResult }) => {
      upsertTask(p.task);
      addResult(p.result);
      addActivity('task:completed', `Task ${p.task.id.slice(0, 12)}… completed by node ${p.result.nodeId.slice(0, 8)}…`);
    };
    const onFailed = (p: { task: TaskInfo; reason?: string }) => {
      upsertTask(p.task);
      addActivity('task:failed', `Task ${p.task.id.slice(0, 12)}… failed${p.reason ? `: ${p.reason}` : ''}`);
    };
    const onSessionEnded = (p: { session?: SessionInfo; sessionId?: string }) => {
      addActivity('session:ended', `Session ${p.session?.code ?? p.sessionId ?? ''} ended`);
    };
    socket.on(SocketEvents.nodeJoined, onNodeJoined);
    socket.on(SocketEvents.nodeLeft, onNodeLeft);
    socket.on(SocketEvents.taskAssigned, onTask);
    socket.on(SocketEvents.taskProgress, onTask);
    socket.on(SocketEvents.taskCompleted, onCompleted);
    socket.on(SocketEvents.taskFailed, onFailed);
    socket.on(SocketEvents.sessionEnded, onSessionEnded);
    return () => {
      unsub();
      socket.off(SocketEvents.nodeJoined, onNodeJoined);
      socket.off(SocketEvents.nodeLeft, onNodeLeft);
      socket.off(SocketEvents.taskAssigned, onTask);
      socket.off(SocketEvents.taskProgress, onTask);
      socket.off(SocketEvents.taskCompleted, onCompleted);
      socket.off(SocketEvents.taskFailed, onFailed);
      socket.off(SocketEvents.sessionEnded, onSessionEnded);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authKey, setSocketStatus, upsertNode, removeNode, upsertTask, addActivity, addResult]);
}
