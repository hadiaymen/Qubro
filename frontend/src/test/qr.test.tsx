import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { SessionQr } from '../components/qr/SessionQr';
import { QrPanel } from '../components/qr/QrPanel';
import type { SessionInfo } from '@qubro/shared';

const session: SessionInfo = {
  id: 'sess1', code: 'QUBRO-12345', status: 'active', resourceMode: 'balanced',
  modelName: 'model.glb', vertexCount: 3, transform: null, minimumNodes: 1, preparationSeconds: 45,
  expiresAt: new Date(Date.now() + 3600_000).toISOString(),
  createdAt: new Date().toISOString(),
};

describe('QR pairing', () => {
  it('generates a data-URL QR image for the exact join URL', async () => {
    render(<SessionQr joinUrl="https://qubro.vercel.app/join/sess1.token123456" size={256} />);
    const img = await waitFor(() => screen.getByRole('img'));
    expect(img.getAttribute('src')?.startsWith('data:image/png;base64,')).toBe(true);
    expect(img.getAttribute('data-join-url')).toBe('https://qubro.vercel.app/join/sess1.token123456');
  });

  it('rejects empty, malformed and localhost QR URLs', async () => {
    const { rerender } = render(<SessionQr joinUrl="" />);
    expect((await screen.findByRole('alert')).textContent).toMatch(/Could not generate QR code/);
    rerender(<SessionQr joinUrl="http://localhost:5173/join/sess1.token123456" />);
    expect((await screen.findByRole('alert')).textContent).toMatch(/localhost/);
    rerender(<SessionQr joinUrl="https://qubro.vercel.app/join/" />);
    expect((await screen.findByRole('alert')).textContent).toMatch(/missing its session token/);
  });

  it('clears a stale QR when the joining URL changes', async () => {
    const { rerender } = render(<SessionQr joinUrl="https://qubro.vercel.app/join/sess1.token111111" />);
    const first = await waitFor(() => screen.getByRole('img'));
    const firstSrc = first.getAttribute('src');
    rerender(<SessionQr joinUrl="https://qubro.vercel.app/join/sess2.token222222" />);
    expect(screen.queryByRole('img')).toBeNull();
    const second = await waitFor(() => screen.getByRole('img'));
    expect(second.getAttribute('data-join-url')).toContain('sess2.token222222');
    expect(second.getAttribute('src')).not.toBe(firstSrc);
  });

  it('QrPanel shows exact no-session, creating, error and success states', async () => {
    const onCreate = vi.fn();
    const { rerender } = render(
      <QrPanel session={null} joinUrl={null} onlineDevices={0} countdown="—" onCreate={onCreate} />,
    );
    expect(screen.getByText('No active computing session')).toBeTruthy();
    rerender(<QrPanel session={null} joinUrl={null} onlineDevices={0} countdown="—" creating onCreate={onCreate} />);
    expect(screen.getByText('Creating secure session...')).toBeTruthy();
    rerender(
      <QrPanel session={null} joinUrl={null} onlineDevices={0} countdown="—" error="Backend unavailable" onCreate={onCreate} />,
    );
    expect(screen.getByText('Backend unavailable')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Retry Session Creation/ })).toBeTruthy();
    rerender(
      <QrPanel
        session={session}
        joinUrl="https://qubro.vercel.app/join/sess1.token123456"
        onlineDevices={2}
        countdown="01:00:00"
        onCreate={onCreate}
      />,
    );
    expect(await waitFor(() => screen.getByTestId('session-qr'))).toBeTruthy();
    expect(screen.getByText('QUBRO-12345')).toBeTruthy();
    expect(screen.getByText(/2 devices online/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Copy Link/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /New Session/ })).toBeTruthy();
  });

  it('QrPanel disables expired QR instead of leaving it scannable', () => {
    render(
      <QrPanel
        session={{ ...session, status: 'expired' }}
        joinUrl="https://qubro.vercel.app/join/sess1.token123456"
        onlineDevices={0}
        countdown="expired"
        onCreate={vi.fn()}
      />,
    );
    expect(screen.getByText('Session expired')).toBeTruthy();
    expect(screen.queryByTestId('session-qr')).toBeNull();
    expect(screen.queryByRole('button', { name: /Copy Link/ })).toBeNull();
  });
});
