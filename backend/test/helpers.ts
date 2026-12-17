import request from 'supertest';
import { io as ioClient, type Socket } from 'socket.io-client';
import {
  checksumVertices,
  float32ToBase64,
  transformVertices,
  type Capabilities,
  type TransformDescriptor,
} from '@qubro/shared';
import { createQubroServer, type QubroServer } from '../src/app.js';

export interface TestServer {
  server: QubroServer;
  baseUrl: string;
  api: ReturnType<typeof request>;
  close: () => Promise<void>;
}

const socketsByServer = new WeakMap<QubroServer, Set<Socket>>();

export async function startTestServer(): Promise<TestServer> {
  const server = createQubroServer();
  await new Promise<void>((resolve) => server.httpServer.listen(0, '127.0.0.1', resolve));
  const address = server.httpServer.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  const sockets = new Set<Socket>();
  socketsByServer.set(server, sockets);
  return {
    server,
    baseUrl: `http://127.0.0.1:${port}`,
    api: request(server.httpServer),
    close: async () => {
      for (const socket of sockets) socket.disconnect();
      sockets.clear();
      await server.close();
    },
  };
}

export function disconnectTestSockets(server: QubroServer): void {
  const sockets = socketsByServer.get(server);
  if (!sockets) return;
  for (const socket of sockets) socket.disconnect();
  sockets.clear();
}

/** Connect a registered node and wait until socket + heartbeat marks it online. */
export async function connectNodeSocket(
  t: TestServer,
  session: CreatedSession,
  nodeId: string,
): Promise<Socket> {
  const socket = ioClient(t.baseUrl, {
    auth: { joinToken: session.joinToken, nodeId },
    transports: ['websocket'],
    reconnection: false,
  });
  socketsByServer.get(t.server)?.add(socket);
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('node socket connect timeout')), 5000);
    socket.once('connect', () => { clearTimeout(timer); resolve(); });
    socket.once('connect_error', (err) => { clearTimeout(timer); reject(err); });
  });
  for (let i = 0; i < 50; i++) {
    const node = await t.server.prisma.node.findUnique({ where: { id: nodeId } });
    if (node?.status === 'online' && t.server.services.nodes.hasSocket(nodeId)) return socket;
    await sleep(20);
  }
  throw new Error('node did not become online after socket + heartbeat');
}

/** Wipe all tables (FK-safe order) between tests. */
export async function resetDb(server: QubroServer): Promise<void> {
  disconnectTestSockets(server);
  const p = server.prisma;
  await p.activityLog.deleteMany();
  await p.taskResult.deleteMany();
  await p.task.deleteMany();
  await p.node.deleteMany();
  await p.session.deleteMany();
  await p.user.deleteMany();
}

export const testCapabilities: Capabilities = {
  webWorker: true,
  webAssembly: true,
  webGpu: false,
  hardwareConcurrency: 8,
  deviceMemoryGb: 8,
  batteryLevel: 0.9,
  batteryCharging: true,
  online: true,
};

export interface CreatedSession {
  id: string;
  code: string;
  joinToken: string;
  hostToken: string;
  joinUrl: string | null;
  network: unknown;
  /** Full session info as returned by POST /api/sessions. */
  session: {
    minimumNodes: number;
    preparationSeconds: number;
    [key: string]: unknown;
  };
}

export async function createSession(
  api: TestServer['api'],
  body: Record<string, unknown> = {},
): Promise<CreatedSession> {
  // SPEC-V5: sessions now default to minimumNodes=1, which gates the first
  // task until a node connects. Most pre-v5 tests deliberately queue tasks
  // before any node joins (legacy behaviour), so the helper opts into
  // minimumNodes=0 unless a test passes an explicit value. Tests for the
  // real defaults must POST /api/sessions directly.
  const res = await api
    .post('/api/sessions')
    .send({ minimumNodes: 0, ...body })
    .expect(201);
  return {
    session: res.body.session,
    id: res.body.session.id,
    code: res.body.session.code,
    joinToken: res.body.joinToken,
    hostToken: res.body.hostToken,
    joinUrl: res.body.joinUrl ?? null,
    network: res.body.network,
  };
}

export async function joinNode(
  t: TestServer,
  session: CreatedSession,
  fingerprint: string,
  options: { connectSocket?: boolean } = {},
): Promise<{ nodeId: string; deduped: boolean; socket?: Socket }> {
  const res = await t.api
    .post(`/api/sessions/${session.id}/join`)
    .send({
      joinToken: session.joinToken,
      deviceFingerprint: fingerprint,
      deviceLabel: `Test phone ${fingerprint}`,
      deviceInfo: {
        browser: 'Chrome', browserVersion: '131', operatingSystem: 'Android',
        platform: 'Linux armv8l', deviceType: 'mobile', networkType: '4g',
        language: 'en-IN', timezone: 'Asia/Kolkata',
        screen: { width: 390, height: 844, pixelRatio: 3 },
      },
      capabilities: testCapabilities,
    })
    .expect((r) => {
      if (r.status !== 200 && r.status !== 201) {
        throw new Error(`join failed: ${r.status} ${JSON.stringify(r.body)}`);
      }
    });
  const nodeId = res.body.node.id as string;
  // A real phone becomes online only after socket + heartbeat. Tests use
  // the same path by default; registration-only tests opt out explicitly.
  const socket = options.connectSocket === false
    ? undefined
    : await connectNodeSocket(t, session, nodeId);
  return { nodeId, deduped: res.body.deduped, socket };
}

export const scaleTransform: TransformDescriptor = { type: 'scale', scale: [2, 3, 4] };

export function makeVertices(count: number): Float32Array {
  const v = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    v[i * 3] = i * 0.5;
    v[i * 3 + 1] = i * -0.25;
    v[i * 3 + 2] = i + 1;
  }
  return v;
}

/** A valid task-creation body for `vertexCount` vertices at `offset`. */
export function taskBody(sessionId: string, vertexCount = 100, offset = 0) {
  return {
    sessionId,
    operation: 'vertex-transform',
    vertexOffset: offset,
    vertexCount,
    transform: scaleTransform,
    data: float32ToBase64(makeVertices(vertexCount)),
  };
}

/** The correct result body a node would submit for the given task body. */
export async function correctResult(
  nodeId: string,
  joinToken: string,
  body: ReturnType<typeof taskBody>,
) {
  const input = makeVertices(body.vertexCount);
  const output = transformVertices(input, scaleTransform);
  return {
    nodeId,
    joinToken,
    vertexCount: body.vertexCount,
    checksum: await checksumVertices(output),
    data: float32ToBase64(output),
  };
}

export const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));
