/**
 * Outbound real-time notifications. Implemented by the Socket.IO gateway;
 * services depend only on this interface so they can be tested without a
 * live socket server (tests use a recording emitter).
 */
export interface Emitter {
  /** Send an event to one node's socket(s). */
  toNode(nodeId: string, event: string, data: unknown): void;
  /** Send an event to every client in a session room (host + nodes). */
  toSession(sessionId: string, event: string, data: unknown): void;
  /** Disconnect every socket in a session (session ended/revoked). */
  disconnectSession(sessionId: string): void;
}

export const noopEmitter: Emitter = {
  toNode: () => undefined,
  toSession: () => undefined,
  disconnectSession: () => undefined,
};
