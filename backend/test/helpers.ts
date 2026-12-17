import request from 'supertest';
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

export async function startTestServer(): Promise<TestServer> {
  const server = createQubroServer();
  await new Promise<void>((resolve) => server.httpServer.listen(0, '127.0.0.1', resolve));
  const address = server.httpServer.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  return {
    server,
    baseUrl: `http://127.0.0.1:${port}`,
    api: request(server.httpServer),
    close: async () => {
      await server.close();
    },
  };
}

/** Wipe all tables (FK-safe order) between tests. */
export async function resetDb(server: QubroServer): Promise<void> {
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
}

export async function createSession(
  api: TestServer['api'],
  body: Record<string, unknown> = {},
): Promise<CreatedSession> {
  const res = await api.post('/api/sessions').send(body).expect(201);
  return {
    id: res.body.session.id,
    code: res.body.session.code,
    joinToken: res.body.joinToken,
    hostToken: res.body.hostToken,
  };
}

export async function joinNode(
  api: TestServer['api'],
  session: CreatedSession,
  fingerprint: string,
): Promise<{ nodeId: string; deduped: boolean }> {
  const res = await api
    .post(`/api/sessions/${session.id}/join`)
    .send({
      joinToken: session.joinToken,
      deviceFingerprint: fingerprint,
      deviceLabel: `Test phone ${fingerprint}`,
      capabilities: testCapabilities,
    })
    .expect((r) => {
      if (r.status !== 200 && r.status !== 201) {
        throw new Error(`join failed: ${r.status} ${JSON.stringify(r.body)}`);
      }
    });
  return { nodeId: res.body.node.id, deduped: res.body.deduped };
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
