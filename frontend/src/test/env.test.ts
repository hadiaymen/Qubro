import { describe, it, expect } from 'vitest';
import {
  buildJoinUrl,
  isLanUrl,
  isLocalUrl,
  resolveBackendOrigin,
  resolveFrontendOrigin,
} from '../lib/env';

describe('phone-reachable origin resolution (QR never localhost)', () => {
  it('production QR origin ignores localhost and uses the public origin', () => {
    expect(resolveFrontendOrigin({ currentOrigin: 'http://localhost:5173', isProd: true }))
      .toBe('https://qubro.vercel.app');
    expect(resolveFrontendOrigin({ currentOrigin: 'http://127.0.0.1:4173', isProd: true }))
      .toBe('https://qubro.vercel.app');
    expect(resolveFrontendOrigin({ configured: 'http://localhost:5173', currentOrigin: 'https://qubro.vercel.app', isProd: true }))
      .toBe('https://qubro.vercel.app');
  });

  it('development QR origin requires LAN/public, never localhost', () => {
    expect(resolveFrontendOrigin({ currentOrigin: 'http://localhost:5173', isProd: false })).toBeNull();
    expect(resolveFrontendOrigin({ currentOrigin: 'http://127.0.0.1:5173', isProd: false })).toBeNull();
    expect(resolveFrontendOrigin({ currentOrigin: 'http://0.0.0.0:5173', isProd: false })).toBeNull();
    expect(resolveFrontendOrigin({ currentOrigin: 'http://192.168.1.20:5173', isProd: false }))
      .toBe('http://192.168.1.20:5173');
    expect(resolveFrontendOrigin({
      currentOrigin: 'http://localhost:5173',
      lanConfigured: 'http://192.168.1.20:5173/',
      isProd: false,
    })).toBe('http://192.168.1.20:5173');
  });

  it('phone on LAN frontend derives LAN backend, not phone localhost', () => {
    expect(resolveBackendOrigin({
      configured: 'http://localhost:4000',
      currentOrigin: 'http://192.168.1.20:5173',
      isProd: false,
    })).toBe('http://192.168.1.20:4000');
    expect(resolveBackendOrigin({
      configured: 'http://192.168.1.20:4000',
      currentOrigin: 'http://192.168.1.20:5173',
      isProd: false,
    })).toBe('http://192.168.1.20:4000');
    expect(resolveBackendOrigin({ currentOrigin: 'http://localhost:5173', isProd: false }))
      .toBe('http://localhost:4000');
  });

  it('production backend origin never falls back to localhost', () => {
    expect(resolveBackendOrigin({ isProd: true })).toBe('https://qubro-backend.onrender.com');
    expect(resolveBackendOrigin({ configured: 'http://localhost:4000', isProd: true }))
      .toBe('https://qubro-backend.onrender.com');
  });

  it('buildJoinUrl validates backend URL and rejects empty/localhost/fake tokens', () => {
    expect(buildJoinUrl('sess1', 'token123456', 'http://192.168.1.20:5173/join/sess1.token123456', null))
      .toBe('http://192.168.1.20:5173/join/sess1.token123456');
    expect(buildJoinUrl('sess1', 'token123456', 'http://localhost:5173/join/sess1.token123456', null)).toBeNull();
    expect(buildJoinUrl('sess1', 'token123456', 'https://qubro.vercel.app/join/other.token123456', 'https://qubro.vercel.app'))
      .toBe('https://qubro.vercel.app/join/sess1.token123456');
    expect(buildJoinUrl('', 'token123456', null, 'https://qubro.vercel.app')).toBeNull();
    expect(buildJoinUrl('sess1', '', null, 'https://qubro.vercel.app')).toBeNull();
    expect(buildJoinUrl('sess1', 'undefined', null, null)).toBeNull();
  });

  it('recognises loopback and LAN hosts', () => {
    expect(isLocalUrl('http://localhost:4000')).toBe(true);
    expect(isLocalUrl('http://127.0.0.1:4000')).toBe(true);
    expect(isLocalUrl('http://0.0.0.0:5173')).toBe(true);
    expect(isLanUrl('http://192.168.1.20:5173')).toBe(true);
    expect(isLanUrl('http://198.19.0.2:5173')).toBe(false);
    expect(isLocalUrl('https://qubro.vercel.app')).toBe(false);
  });
});
