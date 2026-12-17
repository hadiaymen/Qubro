import { io, type Socket } from 'socket.io-client';
import { WS_URL } from '../lib/env';

/**
 * Socket.IO client, matched to the real gateway (backend/src/websocket/gateway.ts).
 * Handshake auth is one of:
 * - host: { hostToken, sessionId }
 * - node: { joinToken, nodeId }
 * Anything else is rejected with "unauthorized". The client is a singleton per
 * page load: a page is either a host or a node, never both.
 */
export type SocketAuth = { hostToken: string; sessionId: string } | { joinToken: string; nodeId: string };
export type SocketStatus = 'disconnected' | 'connecting' | 'connected' | 'reconnecting';

let socket: Socket | null = null;
let socketAuthKey = '';
const statusListeners = new Set<(s: SocketStatus) => void>();
let currentStatus: SocketStatus = 'disconnected';

function setStatus(s: SocketStatus): void {
  currentStatus = s;
  for (const l of statusListeners) l(s);
}

export function getSocketStatus(): SocketStatus {
  return currentStatus;
}

export function onSocketStatus(fn: (s: SocketStatus) => void): () => void {
  statusListeners.add(fn);
  fn(currentStatus);
  return () => {
    statusListeners.delete(fn);
  };
}

export function getSocket(auth: SocketAuth): Socket {
  const key = JSON.stringify(auth);
  if (socket && socketAuthKey === key) return socket;
  if (socket) {
    socket.disconnect();
    socket = null;
  }
  socketAuthKey = key;
  setStatus('connecting');
  socket = io(WS_URL, {
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 2000,
    reconnectionDelayMax: 15000,
    timeout: 20000,
    auth,
  });
  socket.on('connect', () => setStatus('connected'));
  socket.on('disconnect', () => setStatus('reconnecting'));
  socket.on('connect_error', () => setStatus('reconnecting'));
  socket.io.on('reconnect', () => setStatus('connected'));
  return socket;
}

export function disconnectSocket(): void {
  socket?.disconnect();
  socket = null;
  socketAuthKey = '';
  setStatus('disconnected');
}
