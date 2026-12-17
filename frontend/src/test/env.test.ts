import { describe, it, expect } from 'vitest';
import { isLocalUrl, resolveBackendOrigin, resolveFrontendOrigin } from '../lib/env';

describe('production origin resolution (QR + backend never localhost in prod)', () => {
  it('production QR origin ignores a localhost current origin', () => {
    expect(resolveFrontendOrigin({ currentOrigin: 'http://localhost:5173', isProd: true }))
      .toBe('https://qubro.vercel.app');
    expect(resolveFrontendOrigin({ currentOrigin: 'http://127.0.0.1:4173', isProd: true }))
      .toBe('https://qubro.vercel.app');
  });

  it('production QR origin uses the public origin the host actually opened', () => {
    expect(resolveFrontendOrigin({ currentOrigin: 'https://qubro.vercel.app', isProd: true }))
      .toBe('https://qubro.vercel.app');
  });

  it('explicit VITE_FRONTEND_URL wins in prod, but a localhost value does not', () => {
    expect(resolveFrontendOrigin({ configured: 'https://qubro.example.com/', currentOrigin: 'https://qubro.vercel.app', isProd: true }))
      .toBe('https://qubro.example.com');
    expect(resolveFrontendOrigin({ configured: 'http://localhost:5173', currentOrigin: 'https://qubro.vercel.app', isProd: true }))
      .toBe('https://qubro.vercel.app');
  });

  it('dev builds keep local/LAN origins for local-network testing', () => {
    expect(resolveFrontendOrigin({ currentOrigin: 'http://localhost:5173', isProd: false }))
      .toBe('http://localhost:5173');
    expect(resolveFrontendOrigin({ currentOrigin: 'http://192.168.1.20:5173', isProd: false }))
      .toBe('http://192.168.1.20:5173');
  });

  it('production backend origin never falls back to localhost', () => {
    expect(resolveBackendOrigin({ isProd: true })).toBe('https://qubro-backend.onrender.com');
    expect(resolveBackendOrigin({ configured: 'http://localhost:4000', isProd: true }))
      .toBe('https://qubro-backend.onrender.com');
    expect(resolveBackendOrigin({ configured: 'https://qubro-backend.onrender.com/', isProd: true }))
      .toBe('https://qubro-backend.onrender.com');
    expect(resolveBackendOrigin({ isProd: false })).toBe('http://localhost:4000');
  });

  it('isLocalUrl recognises loopback hosts only', () => {
    expect(isLocalUrl('http://localhost:4000')).toBe(true);
    expect(isLocalUrl('http://127.0.0.1:4000')).toBe(true);
    expect(isLocalUrl('https://qubro.vercel.app')).toBe(false);
    expect(isLocalUrl('http://192.168.1.20:5173')).toBe(false);
    expect(isLocalUrl('not a url')).toBe(false);
  });
});
