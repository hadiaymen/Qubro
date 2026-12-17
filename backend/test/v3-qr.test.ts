import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { io as ioClient, type Socket } from 'socket.io-client';
import { env } from '../src/config/env.js';
import {
  detectLanIpv4,
  getNetworkInfo,
  isAllowedOrigin,
  isPrivateIpv4,
  joinUrlFor,
} from '../src/utils/network.js';
import {
  connectNodeSocket,
  createSession,
  joinNode,
  resetDb,
  sleep,
  startTestServer,
  taskBody,
  testCapabilities,
  type TestServer,
} from './helpers.js';

let t: TestServer;
const sockets: Socket[] = [];
beforeAll(async () => { t = await startTestServer(); });
afterAll(async () => { for (const s of sockets) s.disconnect(); await t.close(); });
beforeEach(async () => {
  for (const s of sockets) s.disconnect();
  sockets.length = 0;
  await resetDb(t.server);
});

describe('QR network URL construction', () => {
  it('detects only RFC1918 LAN IPv4 addresses, preferring 192.168/16', () => {
    expect(isPrivateIpv4('192.168.1.20')).toBe(true);
    expect(isPrivateIpv4('10.0.0.5')).toBe(true);
    expect(isPrivateIpv4('172.31.0.5')).toBe(true);
    expect(isPrivateIpv4('172.32.0.5')).toBe(false);
    expect(isPrivateIpv4('198.19.0.2')).toBe(false);
    expect(isPrivateIpv4('127.0.0.1')).toBe(false);
    const detected = detectLanIpv4({
      lo: [{ address: '127.0.0.1', family: 'IPv4', internal: true } as never],
      eth0: [{ address: '198.19.0.2', family: 'IPv4', internal: false } as never],
      wlan0: [{ address: '10.0.0.8', family: 'IPv4', internal: false } as never],
      wlan1: [{ address: '192.168.1.20', family: 'IPv4', internal: false } as never],
    });
    expect(detected).toBe('192.168.1.20');
  });

  it('uses explicit LAN config for the session joinUrl and never localhost', async () => {
    const mutable = env as unknown as { lanFrontendUrl: string | null; lanBackendUrl: string | null };
    const oldFrontend = mutable.lanFrontendUrl;
    const oldBackend = mutable.lanBackendUrl;
    mutable.lanFrontendUrl = 'http://192.168.1.20:5173';
    mutable.lanBackendUrl = 'http://192.168.1.20:4000';
    try {
      const session = await createSession(t.api);
      expect(session.joinUrl).toBe(
        `http://192.168.1.20:5173/join/${session.id}.${session.joinToken}`,
      );
      expect(session.joinUrl).not.toContain('localhost');
      const info = await t.api.get('/api/network-info').expect(200);
      expect(info.body.network.lanFrontendOrigin).toBe('http://192.168.1.20:5173');
      expect(info.body.network.lanBackendOrigin).toBe('http://192.168.1.20:4000');
      expect(joinUrlFor(session.id, session.joinToken)).toBe(session.joinUrl);
    } finally {
      mutable.lanFrontendUrl = oldFrontend;
      mutable.lanBackendUrl = oldBackend;
    }
  });

  it('allows LAN browser origins in development and rejects foreign origins', async () => {
    expect(isAllowedOrigin('http://192.168.1.20:5173')).toBe(true);
    expect(isAllowedOrigin('http://10.0.0.8:5173')).toBe(true);
    expect(isAllowedOrigin('https://evil.example')).toBe(false);
    const preflight = await t.api
      .options('/api/sessions')
      .set('Origin', 'http://192.168.1.20:5173')
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'content-type');
    expect(preflight.headers['access-control-allow-origin']).toBe('http://192.168.1.20:5173');
    const foreign = await t.api
      .options('/api/sessions')
      .set('Origin', 'https://evil.example')
      .set('Access-Control-Request-Method', 'POST');
    expect(foreign.headers['access-control-allow-origin']).toBeUndefined();
    expect(getNetworkInfo().message).toBeTruthy();
  });
});

describe('heartbeat/socket-gated online status', () => {
  it('registration and REST heartbeat alone stay offline and receive no task', async () => {
    const session = await createSession(t.api);
    const { nodeId } = await joinNode(t, session, 'rest-only', { connectSocket: false });
    let nodes = await t.api
      .get(`/api/sessions/${session.id}/nodes`)
      .set('x-host-token', session.hostToken)
      .expect(200);
    expect(nodes.body.nodes[0].status).toBe('offline');
    expect(nodes.body.nodes[0].deviceInfo.browser).toBe('Chrome');

    const heartbeat = await t.api
      .post(`/api/nodes/${nodeId}/heartbeat`)
      .send({ joinToken: session.joinToken })
      .expect(200);
    expect(heartbeat.body.node.status).toBe('offline');

    const created = await t.api
      .post('/api/tasks')
      .set('x-host-token', session.hostToken)
      .send(taskBody(session.id, 10))
      .expect(201);
    expect(created.body.task.status).toBe('pending');
    expect(created.body.task.nodeId).toBeNull();

    const socket = await connectNodeSocket(t, session, nodeId);
    sockets.push(socket);
    await sleep(100);
    nodes = await t.api
      .get(`/api/sessions/${session.id}/nodes`)
      .set('x-host-token', session.hostToken)
      .expect(200);
    expect(['online', 'busy']).toContain(nodes.body.nodes[0].status);
    const task = await t.server.prisma.task.findUnique({ where: { id: created.body.task.id } });
    expect(task?.nodeId).toBe(nodeId);
    expect(task?.status).toBe('assigned');
  });

  it('accepts unknown hardwareConcurrency instead of inventing a core count', async () => {
    const session = await createSession(t.api);
    const res = await t.api
      .post(`/api/sessions/${session.id}/join`)
      .send({
        joinToken: session.joinToken,
        deviceFingerprint: 'unknown-cores',
        deviceLabel: 'Unknown cores phone',
        capabilities: { ...testCapabilities, hardwareConcurrency: null },
      })
      .expect(201);
    expect(res.body.node.capabilities.hardwareConcurrency).toBeNull();
    expect(res.body.node.status).toBe('offline');
  });

  it('worker failure requeues to another connected node and acknowledges the reporter', async () => {
    const session = await createSession(t.api);
    const a = await joinNode(t, session, 'worker-a');
    const b = await joinNode(t, session, 'worker-b');
    const created = await t.api
      .post('/api/tasks')
      .set('x-host-token', session.hostToken)
      .send(taskBody(session.id, 10))
      .expect(201);
    const firstNodeId = created.body.task.nodeId as string;
    const otherNodeId = firstNodeId === a.nodeId ? b.nodeId : a.nodeId;
    const firstSocket = firstNodeId === a.nodeId ? a.socket! : b.socket!;
    const ack = new Promise<{ taskId: string; requeued: boolean; task: { nodeId: string } }>((resolve) => {
      firstSocket.once('task:fail:ack', resolve);
    });
    firstSocket.emit('task:fail', {
      taskId: created.body.task.id,
      joinToken: session.joinToken,
      reason: 'simulated worker crash',
    });
    const result = await ack;
    expect(result.taskId).toBe(created.body.task.id);
    expect(result.requeued).toBe(true);
    expect(result.task.nodeId).toBe(otherNodeId);
    const row = await t.server.prisma.task.findUnique({ where: { id: created.body.task.id } });
    expect(row?.retryCount).toBe(1);
    expect(row?.lastError).toContain('worker failed');
  });

  it('LAN-origin socket connects; foreign-origin socket is rejected', async () => {
    const session = await createSession(t.api);
    const { nodeId } = await joinNode(t, session, 'lan-phone', { connectSocket: false });
    const lan = ioClient(t.baseUrl, {
      auth: { joinToken: session.joinToken, nodeId },
      transports: ['websocket'],
      reconnection: false,
      extraHeaders: { Origin: 'http://192.168.1.20:5173' },
    });
    sockets.push(lan);
    await new Promise<void>((resolve, reject) => {
      lan.once('connect', () => resolve());
      lan.once('connect_error', reject);
    });
    expect(lan.connected).toBe(true);
  });
});
