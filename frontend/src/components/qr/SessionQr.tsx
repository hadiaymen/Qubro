import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

/** Real per-session QR via `qrcode`, in binding colours (#252525 on #EEEEEE). */
export function SessionQr({ joinUrl, size = 240 }: { joinUrl: string; size?: number }) {
  const [dataUrl, setDataUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    QRCode.toDataURL(joinUrl, { width: size, margin: 2, color: { dark: '#252525', light: '#EEEEEE' } })
      .then((u) => {
        if (alive) setDataUrl(u);
      })
      .catch((e: Error) => {
        if (alive) setError(e.message);
      });
    return () => {
      alive = false;
    };
  }, [joinUrl, size]);
  if (error) return <p className="font-body text-body-sm text-primary-text">Could not generate QR code: {error}</p>;
  if (!dataUrl)
    return (
      <div style={{ width: size, height: size }} className="flex items-center justify-center rounded-[12px] bg-secondary-panel font-body text-body-sm text-secondary-text">
        Generating QR code…
      </div>
    );
  return (
    <img
      src={dataUrl}
      alt={`QR code to join this Qubro session: ${joinUrl}`}
      width={size}
      height={size}
      className="rounded-[12px] bg-active-element"
    />
  );
}
