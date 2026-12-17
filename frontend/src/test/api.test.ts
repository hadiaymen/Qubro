import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError } from '../services/api';

const session = {
  id: 'sess1', code: 'QUBRO-12345', status: 'active', resourceMode: 'balanced',
  modelName: null, vertexCount: 0, transform: null,
  expiresAt: new Date(Date.now() + 3600_000).toISOString(),
  createdAt: new Date().toISOString(),
};

afterEach(() => vi.unstubAllGlobals());

describe('API client QR/session safety', () => {
  it('parses nested backend errors instead of [object Object]', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(
      JSON.stringify({ error: { code: 'gone', message: 'session token has expired' } }),
      { status: 410, headers: { 'Content-Type': 'application/json' } },
    )));
    await expect(api.getSession('sess1', { joinToken: 'token123456' }))
      .rejects.toMatchObject({ status: 410, code: 'gone', message: 'session token has expired' });
  });

  it('rejects a malformed create-session response with no token', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(
      JSON.stringify({ session, joinToken: '', hostToken: 'host-token-123456', joinUrl: null }),
      { status: 201, headers: { 'Content-Type': 'application/json' } },
    )));
    await expect(api.createSession({})).rejects.toThrow(/missing join token; no QR code was generated/);
  });

  it('validates the backend joinUrl against the exact session and token', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(
      JSON.stringify({
        session,
        joinToken: 'join-token-123456',
        hostToken: 'host-token-123456',
        joinUrl: 'http://192.168.1.20:5173/join/sess1.join-token-123456',
        network: null,
      }),
      { status: 201, headers: { 'Content-Type': 'application/json' } },
    )));
    const result = await api.createSession({});
    expect(result.joinUrl).toBe('http://192.168.1.20:5173/join/sess1.join-token-123456');
  });

  it('times out a hanging backend with a meaningful error', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn((_url: string, init: RequestInit) => new Promise((_resolve, reject) => {
      init.signal?.addEventListener('abort', () => {
        const err = new Error('aborted');
        err.name = 'AbortError';
        reject(err);
      });
    })));
    const promise = api.health();
    const assertion = expect(promise).rejects.toBeInstanceOf(ApiError);
    await vi.advanceTimersByTimeAsync(20_001);
    await assertion;
    vi.useRealTimers();
  });
});
