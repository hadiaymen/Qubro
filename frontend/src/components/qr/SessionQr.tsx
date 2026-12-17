import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { isLocalUrl } from '../../lib/env';

/**
 * Real per-session QR via `qrcode`, in export colours (#18181B on #FFFFFF).
 * Medium error correction and a four-module quiet zone keep the code
 * scannable from a phone camera. Invalid/empty/loopback URLs are rejected
 * here as a last line of defence; stale QR/error state is cleared whenever
 * the joining URL changes.
 */
export function SessionQr({ joinUrl, size = 256 }: { joinUrl: string; size?: number }) {
  const [state, setState] = useState<{ url: string; dataUrl: string | null; error: string | null }>({
    url: joinUrl,
    dataUrl: null,
    error: null,
  });

  useEffect(() => {
    let alive = true;
    setState({ url: joinUrl, dataUrl: null, error: null });
    let parsed: URL;
    try {
      parsed = new URL(joinUrl);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error('joining URL must use http or https');
      }
      if (isLocalUrl(joinUrl)) {
        throw new Error('joining URL points to localhost, which a phone cannot reach');
      }
      if (!parsed.pathname.startsWith('/join/') || parsed.pathname.length <= '/join/'.length) {
        throw new Error('joining URL is missing its session token');
      }
    } catch (e) {
      setState({ url: joinUrl, dataUrl: null, error: (e as Error).message });
      return () => { alive = false; };
    }
    QRCode.toDataURL(joinUrl, {
      width: Math.max(256, size),
      margin: 4,
      errorCorrectionLevel: 'M',
      color: { dark: '#18181B', light: '#FFFFFF' },
    })
      .then((dataUrl) => {
        if (alive) setState({ url: joinUrl, dataUrl, error: null });
      })
      .catch((e: Error) => {
        if (alive) setState({ url: joinUrl, dataUrl: null, error: e.message });
      });
    return () => {
      alive = false;
    };
  }, [joinUrl, size]);

  const current = state.url === joinUrl ? state : { dataUrl: null, error: null };
  if (current.error) {
    return (
      <p role="alert" className="max-w-sm text-center font-body text-body-sm text-on-surface">
        Could not generate QR code: {current.error}
      </p>
    );
  }
  if (!current.dataUrl) {
    return (
      <div
        style={{ width: size, height: size }}
        role="status"
        className="flex items-center justify-center rounded-lg bg-surface-container-low font-body text-body-sm text-on-surface-variant"
      >
        Generating QR code…
      </div>
    );
  }
  return (
    <img
      src={current.dataUrl}
      alt={`QR code to join this Qubro session: ${joinUrl}`}
      width={size}
      height={size}
      data-testid="session-qr"
      data-join-url={joinUrl}
      className="rounded-lg bg-surface-container"
    />
  );
}
