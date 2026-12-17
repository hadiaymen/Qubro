import { useState } from 'react';
import type { SessionInfo } from '@qubro/shared';
import { Button } from '../ui/button';
import { Alert } from '../ui/primitives';
import { Icon } from '../common/Icon';
import { SessionQr } from './SessionQr';
import { QR_ORIGIN_UNAVAILABLE_MESSAGE } from '../../lib/env';
import { copyText, formatNumber } from '../../lib/utils';

export interface QrPanelProps {
  session: SessionInfo | null;
  joinUrl: string | null;
  onlineDevices: number;
  countdown: string;
  creating?: boolean;
  error?: string | null;
  onCreate: () => void;
  onEndSession?: () => void;
  endDisabled?: boolean;
  compact?: boolean;
}

/**
 * The one QR connection panel used by Dashboard and Session pairing.
 * States are explicit and honest: no session, creating, backend/LAN
 * failure with retry, expired, and success with a real dynamic QR.
 * It never renders an empty/fake QR placeholder indefinitely.
 */
export function QrPanel({
  session,
  joinUrl,
  onlineDevices,
  countdown,
  creating = false,
  error = null,
  onCreate,
  onEndSession,
  endDisabled = false,
  compact = false,
}: QrPanelProps) {
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);
  const expired = Boolean(session && (session.status !== 'active' || countdown === 'expired'));
  const qrUnavailable = Boolean(session && !joinUrl && !expired);

  if (creating) {
    return (
      <div className="flex flex-col items-center gap-gutter-md rounded-lg border border-outline-variant bg-surface-container-low px-gutter-lg py-gutter-lg text-center" role="status">
        <Icon name="progress_activity" className="animate-spin text-[36px] text-on-surface-variant" />
        <p className="font-title text-title-sm text-on-surface">Creating secure session...</p>
        <p className="max-w-md font-body text-body-sm text-on-surface-variant">
          Contacting the QUBRO backend and requesting a real session token. A sleeping hosted backend can take about a minute to wake.
        </p>
      </div>
    );
  }

  if (!session) {
    return (
      <div className="flex flex-col items-center gap-gutter-md rounded-lg border border-dashed border-outline-variant bg-surface-container-low px-gutter-lg py-gutter-lg text-center">
        <Icon name="qr_code_2" className="text-[36px] text-on-surface-variant" />
        <p className="font-title text-title-sm text-on-surface">No active computing session</p>
        <p className="max-w-md font-body text-body-sm text-on-surface-variant">
          Start a secure session to generate a dynamic QR code for a smartphone.
        </p>
        {error && <Alert tone="danger">{error}</Alert>}
        <Button onClick={onCreate}>
          <Icon name="qr_code_2" className="text-[18px]" /> {error ? 'Retry Session Creation' : 'Start Secure Session'}
        </Button>
      </div>
    );
  }

  if (error && !joinUrl) {
    return (
      <div className="flex flex-col items-center gap-gutter-md rounded-lg border border-outline-variant bg-surface-container-low px-gutter-lg py-gutter-lg text-center">
        <Icon name="cancel" className="text-[36px] text-on-surface-variant" />
        <p className="font-title text-title-sm text-on-surface">QR code could not be generated</p>
        <Alert tone="danger">{error}</Alert>
        <div className="flex flex-wrap justify-center gap-gutter-sm">
          <Button onClick={onCreate}>Create New Session</Button>
          {onEndSession && <Button variant="outline" onClick={onEndSession} disabled={endDisabled}>End Session</Button>}
        </div>
      </div>
    );
  }

  if (expired) {
    return (
      <div className="flex flex-col items-center gap-gutter-md rounded-lg border border-outline-variant bg-surface-container-low px-gutter-lg py-gutter-lg text-center">
        <Icon name="schedule" className="text-[36px] text-on-surface-variant" />
        <p className="font-title text-title-sm text-on-surface">Session expired</p>
        <p className="max-w-md font-body text-body-sm text-on-surface-variant">
          Session {session.code} can no longer accept devices. Create a new session for a fresh QR code.
        </p>
        <Button onClick={onCreate}>Create New Session</Button>
      </div>
    );
  }

  if (qrUnavailable || !joinUrl) {
    return (
      <div className="flex flex-col items-center gap-gutter-md rounded-lg border border-outline-variant bg-surface-container-low px-gutter-lg py-gutter-lg text-center">
        <Icon name="wifi_off" className="text-[36px] text-on-surface-variant" />
        <p className="font-title text-title-sm text-on-surface">Session created, but QR address is unavailable</p>
        <Alert tone="warning">{QR_ORIGIN_UNAVAILABLE_MESSAGE}</Alert>
        <dl className="w-full divide-y divide-outline-variant rounded-lg border border-outline-variant bg-surface-container px-3 text-left">
          <div className="flex justify-between gap-gutter-sm py-2.5">
            <dt className="font-label text-label-sm text-on-surface-variant">Session ID</dt>
            <dd className="font-mono text-mono-sm text-on-surface">{session.code}</dd>
          </div>
          <div className="flex justify-between gap-gutter-sm py-2.5">
            <dt className="font-label text-label-sm text-on-surface-variant">Connected devices</dt>
            <dd className="font-mono text-mono-sm tabular-nums text-on-surface">{formatNumber(onlineDevices)}</dd>
          </div>
        </dl>
        <div className="flex flex-wrap justify-center gap-gutter-sm">
          <Button onClick={onCreate}>Create New Session</Button>
          {onEndSession && <Button variant="outline" onClick={onEndSession} disabled={endDisabled}>End Session</Button>}
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-gutter-md">
      <div className="flex justify-center rounded-lg border border-outline-variant bg-surface-container p-gutter-md">
        <SessionQr joinUrl={joinUrl} size={compact ? 224 : 256} />
      </div>
      {onlineDevices > 0 ? (
        <p className="flex items-center gap-gutter-sm rounded-lg bg-surface-container-low px-3 py-2.5 font-body text-body-sm text-on-surface" role="status">
          <Icon name="check_circle" className="text-[18px]" />
          Device successfully connected to session. {onlineDevices} device{onlineDevices === 1 ? '' : 's'} online.
        </p>
      ) : (
        <p className="flex items-center gap-gutter-sm rounded-lg bg-surface-container-low px-3 py-2.5 font-body text-body-sm text-on-surface-variant" role="status">
          <Icon name="progress_activity" className="animate-spin text-[18px]" />
          Waiting for device connection…
        </p>
      )}
      {copyError && <Alert tone="danger">{copyError}</Alert>}
      {error && <Alert tone="warning">{error}</Alert>}
      <dl className="divide-y divide-outline-variant rounded-lg border border-outline-variant bg-surface-container-low px-3">
        <div className="flex items-center justify-between gap-gutter-sm py-2.5">
          <dt className="font-label text-label-sm text-on-surface-variant">Session ID</dt>
          <dd className="font-mono text-mono-sm text-on-surface">{session.code}</dd>
        </div>
        <div className="flex flex-col gap-gutter-xs py-2.5">
          <dt className="font-label text-label-sm text-on-surface-variant">Connection URL</dt>
          <dd className="break-all font-mono text-mono-sm text-on-surface">{joinUrl}</dd>
        </div>
        <div className="flex items-center justify-between gap-gutter-sm py-2.5">
          <dt className="font-label text-label-sm text-on-surface-variant">Connection status</dt>
          <dd className="font-mono text-mono-sm text-on-surface">{onlineDevices > 0 ? 'Connected' : 'Waiting'}</dd>
        </div>
        <div className="flex items-center justify-between gap-gutter-sm py-2.5">
          <dt className="font-label text-label-sm text-on-surface-variant">QR expires in</dt>
          <dd className="font-mono text-mono-sm tabular-nums text-on-surface">{countdown}</dd>
        </div>
        <div className="flex items-center justify-between gap-gutter-sm py-2.5">
          <dt className="font-label text-label-sm text-on-surface-variant">Connected devices</dt>
          <dd className="font-mono text-mono-sm tabular-nums text-on-surface">{formatNumber(onlineDevices)}</dd>
        </div>
      </dl>
      <div className="flex flex-wrap gap-gutter-sm">
        <Button
          variant="secondary"
          className="flex-1"
          onClick={() => {
            setCopyError(null);
            void copyText(joinUrl).then((ok) => {
              if (ok) {
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              } else {
                setCopyError('Copy failed in this browser context — copy the connection URL above manually.');
              }
            });
          }}
        >
          <Icon name={copied ? 'check' : 'content_copy'} className="text-[18px]" /> {copied ? 'Copied!' : 'Copy Link'}
        </Button>
        <Button variant="outline" className="flex-1" onClick={onCreate}>
          <Icon name="refresh" className="text-[18px]" /> New Session
        </Button>
        {onEndSession && (
          <Button variant="destructive" className="flex-1" onClick={onEndSession} disabled={endDisabled}>
            End Session
          </Button>
        )}
      </div>
      <p className="font-body text-body-sm text-on-surface-variant">
        Join tokens are hashed before storage and expire automatically. “New Session” creates a fresh token and QR code; end the old session if it should stop accepting devices immediately.
      </p>
    </div>
  );
}
