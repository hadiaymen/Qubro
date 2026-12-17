import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api, ApiError } from '../services/api';
import { detectCapabilities, detectDeviceInfo, deviceLabel } from '../utils/capabilities';
import { getSocket, disconnectSocket } from '../services/socket';
import { RESOURCE_LIMITS, SocketEvents } from '@qubro/shared';
import type { Capabilities, DeviceInfo, NodeInfo, TaskPayload, TaskResult } from '@qubro/shared';
import { Button } from '../components/ui/button';
import { Alert } from '../components/ui/primitives';
import { Badge } from '../components/ui/badge';
import { StatusDot } from '../components/common/Status';
import { Icon, LogoTile, deviceIcon } from '../components/common/Icon';
import { cn, formatNumber } from '../lib/utils';
import VertexWorker from '../workers/vertexWorker?worker';

type Phase = 'loading' | 'consent' | 'joining' | 'active' | 'error' | 'disconnected';

/**
 * Join URL format: /join/<sessionId>.<joinToken>
 * The backend has no token->session lookup endpoint, so the QR encodes both
 * the session id (for POST /sessions/:id/join) and the join token.
 */
function parseJoinParam(param: string): { sessionId: string; joinToken: string } | null {
  const dot = param.indexOf('.');
  if (dot <= 0 || dot === param.length - 1) return null;
  return { sessionId: param.slice(0, dot), joinToken: param.slice(dot + 1) };
}

/** Stable per-device fingerprint for duplicate-registration protection. */
function deviceFingerprint(): string {
  try {
    let fp = localStorage.getItem('qubro-device-fingerprint');
    if (!fp) {
      fp = crypto.randomUUID();
      localStorage.setItem('qubro-device-fingerprint', fp);
    }
    return fp;
  } catch {
    return `anon-${Math.random().toString(36).slice(2)}`;
  }
}

/**
 * Mobile computing node — export mobile composition (max-w-md, logo
 * tile + QUBRO NODE header, session/device/capabilities/resource cards,
 * Participate + Disconnect footer). Consent, loading, processing,
 * error and disconnected states use the same language; every value is
 * real detected/session state (latency is the measured heartbeat RTT).
 */
export function JoinPage() {
  const { token } = useParams<{ token: string }>();
  // Memoised: a fresh object every render would re-run the resolve effect
  // and flip an active node back to the consent screen.
  const parsed = useMemo(() => (token ? parseJoinParam(token) : null), [token]);
  const [phase, setPhase] = useState<Phase>('loading');
  const [error, setError] = useState<string | null>(null);
  const [caps, setCaps] = useState<Capabilities | null>(null);
  const [deviceInfo] = useState<DeviceInfo>(() => detectDeviceInfo());
  const [joinStep, setJoinStep] = useState('Registering this device…');
  const [node, setNode] = useState<NodeInfo | null>(null);
  const [tasksDone, setTasksDone] = useState(0);
  const [verticesDone, setVerticesDone] = useState(0);
  const [joinedAt, setJoinedAt] = useState<number | null>(null);
  const [uptimeSec, setUptimeSec] = useState(0);
  const [currentTask, setCurrentTask] = useState<string | null>(null);
  const [online, setOnline] = useState(navigator.onLine);
  const [socketConnected, setSocketConnected] = useState(false);
  const [backgroundNotice, setBackgroundNotice] = useState<string | null>(null);
  const [disconnecting, setDisconnecting] = useState(false);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const phaseRef = useRef<Phase>('loading');
  phaseRef.current = phase;
  const nodeRef = useRef<NodeInfo | null>(null);
  nodeRef.current = node;
  const workerRef = useRef<Worker | null>(null);
  const joinTokenRef = useRef<string | null>(null);
  const socketRef = useRef<ReturnType<typeof getSocket> | null>(null);
  const executingRef = useRef(new Map<string, number>());
  const pendingResultRef = useRef(new Map<string, number>());

  // The join token itself authorises reading the session (x-join-token header).
  const sessionQuery = useQuery({
    queryKey: ['join-session', parsed?.sessionId],
    queryFn: () => api.getSession(parsed!.sessionId, { joinToken: parsed!.joinToken }),
    enabled: !!parsed,
    retry: 1,
  });

  useEffect(() => {
    if (!parsed) {
      setError('This join link is malformed. Ask the host for a fresh QR code.');
      setPhase('error');
      return;
    }
    if (sessionQuery.isSuccess && phaseRef.current === 'loading') {
      void detectCapabilities().then((c) => {
        setCaps(c);
        setError(null);
        setPhase('consent');
      });
    }
    if (sessionQuery.isError && phaseRef.current === 'loading') {
      const status = sessionQuery.error instanceof ApiError ? sessionQuery.error.status : 0;
      setError(status === 410
        ? 'Session expired. Ask the host for a fresh QR code.'
        : `Connection failed: this join link is invalid or the backend is unreachable. ${(sessionQuery.error as Error).message}`);
      setPhase('error');
    }
  }, [parsed, sessionQuery.isSuccess, sessionQuery.isError, sessionQuery.error]);

  useEffect(() => {
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    if (phase !== 'active' || !node || !joinTokenRef.current) return;
    const beat = () => {
      const started = performance.now();
      socketRef.current?.emit(SocketEvents.heartbeat, latencyMs !== null ? { latencyMs } : {});
      void api
        .heartbeat(node.id, joinTokenRef.current!)
        .then(() => setLatencyMs(Math.round(performance.now() - started)))
        .catch(() => { /* surfaces via socket disconnect */ });
    };
    beat();
    const t = setInterval(beat, 15000);
    return () => clearInterval(t);
  }, [phase, node]);

  // Mobile background handling: browsers suspend timers/workers in hidden
  // tabs, so say so honestly, resume heartbeat + socket the moment the tab
  // returns, and best-effort unregister on a real unload (pagehide) so the
  // host requeues this node's tasks immediately instead of after the
  // heartbeat timeout. A bfcache freeze (persisted) keeps the node and
  // resumes on pageshow instead.
  useEffect(() => {
    const resume = () => {
      if (phaseRef.current !== 'active') return;
      setBackgroundNotice('This tab was backgrounded — the browser may have paused computing. Heartbeat resumed; keep this tab open and in the foreground while tasks run.');
      if (nodeRef.current && joinTokenRef.current) {
        void api.heartbeat(nodeRef.current.id, joinTokenRef.current).catch(() => { /* socket state shows it */ });
      }
      const socket = socketRef.current;
      if (socket && !socket.connected) socket.connect();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        if (phaseRef.current === 'active') {
          setBackgroundNotice('Tab backgrounded — mobile browsers may pause this node and its tasks can be redistributed. Return to this tab to resume.');
        }
      } else {
        resume();
      }
    };
    const onPageHide = (e: PageTransitionEvent) => {
      if (e.persisted) return; // bfcache: pageshow will resume
      if (phaseRef.current === 'active' && nodeRef.current && joinTokenRef.current) {
        void api.removeNode(nodeRef.current.id, { joinToken: joinTokenRef.current }, { keepalive: true }).catch(() => { /* unload anyway */ });
      }
      workerRef.current?.terminate();
      disconnectSocket();
    };
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) resume();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('pageshow', onPageShow);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('pageshow', onPageShow);
    };
  }, []);

  useEffect(() => {
    if (phase !== 'active' || !joinedAt) return;
    const t = setInterval(() => setUptimeSec(Math.floor((Date.now() - joinedAt) / 1000)), 1000);
    return () => clearInterval(t);
  }, [phase, joinedAt]);

  useEffect(() => () => {
    workerRef.current?.terminate();
    disconnectSocket();
  }, []);

  function syncCurrentTask() {
    const first = executingRef.current.keys().next();
    setCurrentTask(first.done ? null : first.value);
  }

  function failExecuting(reason: string) {
    if (!parsed) return;
    for (const taskId of executingRef.current.keys()) {
      socketRef.current?.emit(SocketEvents.failTask, {
        taskId,
        joinToken: parsed.joinToken,
        reason,
      });
    }
    executingRef.current.clear();
    pendingResultRef.current.clear();
    syncCurrentTask();
  }

  function createWorker(nodeId: string): Worker {
    const worker = new VertexWorker();
    workerRef.current = worker;
    worker.onmessage = (e: MessageEvent<{ ok: boolean; result?: TaskResult; taskId?: string; error?: string }>) => {
      const msg = e.data;
      if (msg.ok && msg.result) {
        // Do not count completion yet: the backend must validate and ack.
        pendingResultRef.current.set(msg.result.taskId, msg.result.vertexCount);
        socketRef.current?.emit(SocketEvents.submitResult, {
          taskId: msg.result.taskId,
          joinToken: parsed!.joinToken,
          vertexCount: msg.result.vertexCount,
          checksum: msg.result.checksum,
          data: msg.result.data,
        });
      } else if (msg.taskId) {
        executingRef.current.delete(msg.taskId);
        syncCurrentTask();
        socketRef.current?.emit(SocketEvents.failTask, {
          taskId: msg.taskId,
          joinToken: parsed!.joinToken,
          reason: msg.error ?? 'worker error',
        });
        setError(`Worker failed a task; it was returned for redistribution. ${msg.error ?? ''}`.trim());
      }
    };
    worker.onerror = (ev: ErrorEvent) => {
      const message = ev.message || 'unknown worker error';
      failExecuting(`worker crashed: ${message}`);
      worker.terminate();
      if (phaseRef.current === 'active' || phaseRef.current === 'joining') {
        createWorker(nodeId);
      }
      setError(`Worker error: ${message}. Unfinished tasks were returned for redistribution and the worker was restarted.`);
    };
    return worker;
  }

  async function join() {
    if (!parsed || !caps || !sessionQuery.data) return;
    if (!caps.webWorker) {
      setError('This browser does not support Web Workers, which Qubro needs to run workloads off the UI thread. Try a current Chrome, Edge, Firefox or Safari.');
      setPhase('error');
      return;
    }
    setPhase('joining');
    setJoinStep('Registering this device…');
    setError(null);
    let registeredNodeId: string | null = null;
    try {
      const res = await api.joinSession(parsed.sessionId, {
        joinToken: parsed.joinToken,
        deviceFingerprint: deviceFingerprint(),
        deviceLabel: deviceLabel(deviceInfo),
        deviceInfo,
        capabilities: caps,
      });
      registeredNodeId = res.node.id;
      setNode(res.node);
      joinTokenRef.current = parsed.joinToken;
      executingRef.current.clear();
      pendingResultRef.current.clear();
      createWorker(res.node.id);

      setJoinStep('Connecting securely…');
      const socket = getSocket({ joinToken: parsed.joinToken, nodeId: res.node.id });
      socketRef.current = socket;

      socket.on(SocketEvents.taskAssigned, (payload: { task: TaskPayload; deadline?: string }) => {
        if (executingRef.current.has(payload.task.taskId)) return;
        executingRef.current.set(payload.task.taskId, payload.task.vertexCount);
        syncCurrentTask();
        socket.emit(SocketEvents.claimTask, {
          taskId: payload.task.taskId,
          joinToken: parsed.joinToken,
        });
        const worker = workerRef.current ?? createWorker(res.node.id);
        worker.postMessage({ task: payload.task, nodeId: res.node.id });
      });
      socket.on(SocketEvents.resultAck, (ack: { taskId: string; validated: boolean }) => {
        const vertices = pendingResultRef.current.get(ack.taskId) ?? executingRef.current.get(ack.taskId) ?? 0;
        pendingResultRef.current.delete(ack.taskId);
        executingRef.current.delete(ack.taskId);
        syncCurrentTask();
        if (ack.validated) {
          setTasksDone((n) => n + 1);
          setVerticesDone((n) => n + vertices);
        } else {
          setError('A result was rejected by backend validation and the task was redistributed. It was not counted as completed.');
        }
      });
      socket.on(SocketEvents.failTaskAck, (ack: { taskId: string }) => {
        executingRef.current.delete(ack.taskId);
        pendingResultRef.current.delete(ack.taskId);
        syncCurrentTask();
      });
      socket.on('connect', () => {
        setSocketConnected(true);
        socket.emit(SocketEvents.heartbeat, {});
      });
      socket.on('disconnect', () => {
        setSocketConnected(false);
        // Backend requeues this node's unfinished work on disconnect.
        // Clear local execution state so a legitimate reassignment of the
        // same task after reconnect is not ignored as a duplicate.
        executingRef.current.clear();
        pendingResultRef.current.clear();
        syncCurrentTask();
        workerRef.current?.terminate();
        workerRef.current = null;
        if (phaseRef.current === 'active') createWorker(res.node.id);
      });
      socket.on('connect_error', (err: Error) => {
        setSocketConnected(false);
        if (phaseRef.current === 'joining') {
          setJoinStep(`Connection failed (${err.message}) — retrying…`);
        }
      });
      socket.on(SocketEvents.sessionEnded, (payload: { reason?: string }) => {
        setError(payload.reason === 'expired' ? 'Session expired.' : 'The host ended this session.');
        workerRef.current?.terminate();
        workerRef.current = null;
        disconnectSocket();
        setSocketConnected(false);
        setPhase('disconnected');
      });

      // Active only after the authenticated socket actually connects.
      // The gateway then records the initial heartbeat and marks the
      // node online on the host dashboard.
      await new Promise<void>((resolve, reject) => {
        if (socket.connected) { resolve(); return; }
        const timer = setTimeout(() => reject(new Error('WebSocket connection timed out. Check that this phone and the backend are reachable on the same network/public URL.')), 20_000);
        socket.once('connect', () => { clearTimeout(timer); resolve(); });
        socket.once('connect_error', (err: Error) => {
          // Unauthorized/gone will not fix itself; transient network
          // errors get the full timeout/reconnect window.
          if (/unauthorized|gone/i.test(err.message)) {
            clearTimeout(timer);
            reject(err);
          }
        });
      });
      setSocketConnected(true);
      setJoinedAt(Date.now());
      setPhase('active');
    } catch (e) {
      if (registeredNodeId) {
        await api.removeNode(registeredNodeId, { joinToken: parsed.joinToken }).catch(() => { /* best effort */ });
        setNode(null);
        joinTokenRef.current = null;
      }
      workerRef.current?.terminate();
      workerRef.current = null;
      disconnectSocket();
      setSocketConnected(false);
      executingRef.current.clear();
      pendingResultRef.current.clear();
      setError(`Connection failed: ${e instanceof ApiError ? e.message : (e as Error).message}`);
      setPhase('error');
    }
  }

  async function disconnect() {
    if (disconnecting) return;
    setDisconnecting(true);
    try {
      if (node && joinTokenRef.current) await api.removeNode(node.id, { joinToken: joinTokenRef.current });
    } catch {
      /* best effort — socket close below still unregisters the node */
    }
    workerRef.current?.terminate();
    workerRef.current = null;
    disconnectSocket();
    setSocketConnected(false);
    executingRef.current.clear();
    pendingResultRef.current.clear();
    setCurrentTask(null);
    setNode(null);
    joinTokenRef.current = null;
    setError(null);
    setPhase('disconnected');
    setDisconnecting(false);
  }

  const session = sessionQuery.data;
  const uptime = `${String(Math.floor(uptimeSec / 60)).padStart(2, '0')}:${String(uptimeSec % 60).padStart(2, '0')}`;
  const sessionProgress =
    session && session.vertexCount > 0 ? Math.min(100, Math.round((verticesDone / session.vertexCount) * 1000) / 10) : null;

  const statusPill = (() => {
    const base =
      'inline-flex items-center gap-1.5 rounded-full border border-outline-variant bg-surface-container px-2.5 py-1 font-label text-label-sm';
    if (phase === 'active')
      return (
        <span className={cn(base, 'text-on-surface')}>
          <span
            aria-hidden
            className={cn(
              'h-1.5 w-1.5 rounded-full',
              !online ? 'bg-error' : socketConnected ? 'bg-status-connected compute-pulse' : 'bg-status-processing',
            )}
          />
          {!online ? 'Offline' : socketConnected ? (currentTask ? 'Processing' : 'Connected') : 'Reconnecting…'}
        </span>
      );
    if (phase === 'consent' || phase === 'joining')
      return (
        <span className={cn(base, 'text-on-surface-variant')}>
          <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-status-idle" />
          {phase === 'joining' ? 'Registering…' : 'Awaiting approval'}
        </span>
      );
    if (phase === 'loading')
      return (
        <span className={cn(base, 'text-on-surface-variant')}>
          <Icon name="progress_activity" className="animate-spin text-[14px]" /> Connecting…
        </span>
      );
    return (
      <span className={cn(base, 'text-on-surface-variant')}>
        <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-error" />
        {phase === 'error' ? 'Connection failed' : 'Disconnected'}
      </span>
    );
  })();

  const card = 'rounded-lg border border-outline-variant bg-surface-container p-gutter-md flex flex-col gap-gutter-sm';
  const modeLimits = session ? RESOURCE_LIMITS[session.resourceMode] : null;
  const modeExplanation = session
    ? `${session.resourceMode === 'high' ? 'Performance' : session.resourceMode[0].toUpperCase() + session.resourceMode.slice(1)} mode is set by the host for this session: up to ${modeLimits?.maxConcurrentTasksPerNode} concurrent task${modeLimits?.maxConcurrentTasksPerNode === 1 ? '' : 's'} and ${formatNumber(modeLimits?.maxVerticesInFlightPerNode ?? 0)} vertices in flight on this device.`
    : '';

  const sessionCard = session && (
    <section aria-label="Computing Session" className={card}>
      <h2 className="font-headline text-headline-md text-on-surface">{phase === 'active' ? 'Connected Computing Session' : 'Session found'}</h2>
      <dl className="divide-y divide-outline-variant rounded border border-outline-variant bg-surface-container-low">
        <div className="flex items-center justify-between gap-gutter-sm px-3 py-2">
          <dt className="font-label text-label-sm text-on-surface-variant">Session ID</dt>
          <dd className="font-mono text-mono-sm tabular-nums text-on-surface">{session.code}</dd>
        </div>
        <div className="flex items-center justify-between gap-gutter-sm px-3 py-2">
          <dt className="font-label text-label-sm text-on-surface-variant">Host Node</dt>
          <dd className="font-mono text-mono-sm text-on-surface">Host browser session</dd>
        </div>
        <div className="flex items-center justify-between gap-gutter-sm px-3 py-2">
          <dt className="font-label text-label-sm text-on-surface-variant">Round-trip Latency</dt>
          <dd className="font-mono text-mono-sm tabular-nums text-on-surface">
            {phase === 'active' && latencyMs !== null ? `${latencyMs} ms` : '—'}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-gutter-sm px-3 py-2">
          <dt className="font-label text-label-sm text-on-surface-variant">Model</dt>
          <dd className="max-w-[55%] truncate font-mono text-mono-sm text-on-surface">
            {session.modelName ?? 'Unnamed model'} · {formatNumber(session.vertexCount)} vertices
          </dd>
        </div>
      </dl>
    </section>
  );

  const deviceCard = caps && (
    <section aria-label="Device Information" className={card}>
      <h2 className="font-headline text-headline-md text-on-surface">Device Information</h2>
      <div className="flex items-center justify-between gap-gutter-sm">
        <span className="flex min-w-0 items-center gap-gutter-sm">
          <Icon name={deviceIcon(node?.deviceLabel ?? deviceLabel(deviceInfo))} className="shrink-0 text-[20px] text-primary" />
          <span className="min-w-0">
            <span className="block truncate font-title text-title-sm text-on-surface">
              {node?.deviceLabel ?? deviceLabel(deviceInfo)}
            </span>
            <span className="font-body text-body-sm text-on-surface-variant">
              {deviceInfo.browser ?? 'Browser unknown'}{deviceInfo.browserVersion ? ` ${deviceInfo.browserVersion}` : ''} · {deviceInfo.operatingSystem ?? 'OS unknown'} · {deviceInfo.networkType ?? 'Network type not reported'}
              {node ? ` · ID ${node.id.slice(0, 8)}…` : ''}
              {' · '}{caps.webGpu ? 'WebGPU detected (not used)' : caps.webAssembly ? 'WebAssembly' : 'Web Worker'}
              {caps.batteryLevel !== null
                ? ` · Battery ${Math.round(caps.batteryLevel * 100)}%${caps.batteryCharging ? ' (charging)' : ''}`
                : ''}
            </span>
          </span>
        </span>
        <Badge variant={phase === 'active' ? 'success' : 'default'}>Worker</Badge>
      </div>
    </section>
  );

  const capabilityTiles = caps && (
    <section aria-label="Available Capabilities" className={card}>
      <h2 className="font-headline text-headline-md text-on-surface">Available Capabilities</h2>
      <div className="grid grid-cols-3 gap-gutter-sm">
        {(
          [
            ['CPU', caps.hardwareConcurrency === null ? 'Unknown' : `${caps.hardwareConcurrency} Cores`],
            ['GPU', caps.webGpu ? 'WebGPU detected · not used' : 'Not detected'],
            ['Memory', caps.deviceMemoryGb !== null ? `~${caps.deviceMemoryGb} GB` : 'Not reported'],
          ] as Array<[string, string]>
        ).map(([label, value]) => (
          <div key={label} className="flex flex-col gap-1 rounded border border-outline-variant bg-surface-container-low p-2.5">
            <span className="font-label text-label-sm text-on-surface-variant">{label}</span>
            <span className="font-mono text-mono-sm tabular-nums text-on-surface">{value}</span>
          </div>
        ))}
      </div>
      <details>
        <summary className="cursor-pointer font-label text-label-sm text-on-surface-variant">All detected capabilities</summary>
        <div className="mt-gutter-sm">
          <CapabilityList caps={caps} compact />
        </div>
      </details>
    </section>
  );

  const resourceCard = session && (
    <section aria-label="Resource Usage Preference" className={card}>
      <h2 className="font-headline text-headline-md text-on-surface">Resource Usage Preference</h2>
      <div className="grid grid-cols-3 gap-1 rounded border border-outline-variant bg-surface-container-low p-1" role="radiogroup" aria-label="Resource usage preference (set by host)">
        {(
          [
            ['low', 'Low'],
            ['balanced', 'Balanced'],
            ['high', 'Performance'],
          ] as Array<[string, string]>
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={session.resourceMode === value}
            disabled
            title="Set by the host for this session"
            className={cn(
              'rounded-sm py-2 font-label text-label-md',
              session.resourceMode === value
                ? 'border border-outline-variant bg-surface-container-high text-on-surface'
                : 'text-on-surface-variant',
            )}
          >
            {label}
          </button>
        ))}
      </div>
      <p className="font-body text-body-sm text-on-surface-variant">{modeExplanation}</p>
    </section>
  );

  return (
    <div className="min-h-screen bg-surface font-body text-on-surface antialiased">
      <div className="mx-auto flex min-h-screen w-full max-w-md flex-col gap-gutter-md px-gutter-md py-gutter-md">
        {/* Header (export mobile) */}
        <header className="flex items-center justify-between gap-gutter-sm border-b border-outline-variant pb-gutter-sm">
          <span className="flex items-center gap-gutter-sm">
            <LogoTile />
            <span className="font-title text-title-sm tracking-tight text-on-surface">QUBRO NODE</span>
          </span>
          {statusPill}
        </header>

        <div className="flex flex-1 flex-col gap-gutter-md">
          {phase === 'loading' && (
            <section className={cn(card, 'flex-1 items-center justify-center text-center')}>
              <Icon name="progress_activity" className="animate-spin text-[32px] text-on-surface-variant" />
              <p className="font-body text-body-md text-on-surface-variant">Connecting… resolving this join link and checking the session.</p>
            </section>
          )}

          {error && phase !== 'disconnected' && <Alert tone="danger">{error}</Alert>}

          {phase === 'consent' && session && caps && (
            <>
              {sessionCard}
              <section className={card}>
                <h2 className="font-headline text-headline-md text-on-surface">Awaiting approval — join session {session.code}?</h2>
                <p className="font-body text-body-sm text-on-surface-variant">
                  The host wants this device to run vertex-transformation workloads for the model
                  “{session.modelName ?? 'unnamed model'}” ({formatNumber(session.vertexCount)} vertices).
                  Nothing runs until you approve, and you can disconnect anytime.
                </p>
                <p className="font-body text-body-sm text-on-surface-variant">
                  Only the whitelisted <code className="font-mono text-mono-sm">vertex-transform</code> operation
                  runs on this device, inside a Web Worker. No arbitrary code is executed.
                </p>
              </section>
              {deviceCard}
              {capabilityTiles}
              {resourceCard}
            </>
          )}

          {phase === 'joining' && (
            <section className={cn(card, 'flex-1 items-center justify-center text-center')}>
              <Icon name="progress_activity" className="animate-spin text-[32px] text-on-surface-variant" />
              <p className="font-body text-body-md text-on-surface-variant">{joinStep}</p>
            </section>
          )}

          {phase === 'active' && node && (
            <>
              {sessionCard}
              {deviceCard}
              {capabilityTiles}
              {resourceCard}

              {backgroundNotice && (
                <Alert tone="warning">
                  {backgroundNotice}{' '}
                  <button type="button" className="underline" onClick={() => setBackgroundNotice(null)}>Dismiss</button>
                </Alert>
              )}

              <section aria-label="Current Task" className={card}>
                <div className="flex items-center justify-between gap-gutter-sm">
                  <h2 className="font-headline text-headline-md text-on-surface">Current Task</h2>
                  <span className="font-mono text-mono-sm tabular-nums text-on-surface-variant">
                    {sessionProgress !== null ? `${sessionProgress}% of session vertices` : currentTask ? 'Processing' : 'Idle'}
                  </span>
                </div>
                <div className="flex flex-col gap-gutter-xs rounded border border-outline-variant bg-surface-container-low p-2.5">
                  <p className="break-all font-mono text-mono-md text-on-surface">
                    {currentTask ? currentTask.slice(0, 32) : 'Awaiting task assignment'}
                  </p>
                  <p className="font-body text-body-sm text-on-surface-variant">
                    {currentTask
                      ? `vertex-transform · running in a Web Worker${session?.modelName ? ` · Asset: ${session.modelName}` : ''}`
                      : 'The host will dispatch batches automatically.'}
                  </p>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full border border-outline-variant bg-surface-container-low">
                  <div
                    className={cn('h-full bg-primary transition-all duration-surface-enter', currentTask && 'compute-pulse')}
                    style={{ width: `${sessionProgress ?? (currentTask ? 100 : 0)}%` }}
                  />
                </div>
                <div className="grid grid-cols-3 gap-gutter-sm">
                  {(
                    [
                      ['Completed', formatNumber(tasksDone)],
                      ['Vertices Done', formatNumber(verticesDone)],
                      ['Uptime', uptime],
                    ] as Array<[string, string]>
                  ).map(([label, value]) => (
                    <div key={label} className="flex flex-col gap-1 rounded border border-outline-variant bg-surface-container-low p-2.5 text-center">
                      <span className="font-mono text-mono-md tabular-nums text-on-surface">{value}</span>
                      <span className="font-label text-label-sm text-on-surface-variant">{label}</span>
                    </div>
                  ))}
                </div>
                <p className="flex items-center gap-gutter-sm font-body text-body-sm text-on-surface-variant">
                  <StatusDot tone={online && socketConnected ? 'ok' : 'bad'} />
                  {!online
                    ? 'Offline — tasks will be redistributed'
                    : socketConnected
                      ? 'Connected — heartbeat every 15s'
                      : 'Socket reconnecting — tasks may be redistributed'}
                </p>
              </section>
            </>
          )}

          {phase === 'disconnected' && (
            <section className={cn(card, 'flex-1 items-center justify-center text-center')}>
              <Icon name="check_circle" className="text-[40px] text-on-surface-variant" />
              <p className="font-title text-title-sm text-on-surface">Disconnected</p>
              <p className="font-body text-body-sm text-on-surface-variant">
                {error ?? 'This device is no longer processing. Unfinished tasks were returned to the queue for other nodes.'}
              </p>
            </section>
          )}

          {phase === 'error' && (
            <section className={cn(card, 'flex-1 items-center justify-center text-center')}>
              <Icon name="cancel" className="text-[40px] text-on-surface-variant" />
              <p className="font-title text-title-sm text-on-surface">Connection failed</p>
              <p className="font-body text-body-sm text-on-surface-variant">
                Check this phone is on the same network for a LAN QR, or ask the host for a fresh QR code if the session expired.
              </p>
            </section>
          )}
        </div>

        {/* Footer actions (export mobile) */}
        <footer className="mt-auto flex flex-col gap-gutter-sm pt-gutter-sm">
          {phase === 'consent' && (
            <>
              <Button size="lg" className="min-h-[48px] w-full" onClick={() => void join()} disabled={!caps?.webWorker}>
                <Icon name="bolt" className="text-[18px]" /> Participate in Computing
              </Button>
              {caps && !caps.webWorker && (
                <p className="text-center font-body text-body-sm text-on-surface-variant">
                  This browser has no Web Worker support, so it cannot join as a compute node.
                </p>
              )}
              <Button
                variant="destructive"
                size="lg"
                className="min-h-[48px] w-full"
                onClick={() => {
                  setError('You declined to join. Nothing ran on this device and it was not registered with the session.');
                  setPhase('disconnected');
                }}
              >
                Decline
              </Button>
            </>
          )}
          {(phase === 'disconnected' || phase === 'error') && sessionQuery.isSuccess && (
            <>
              <Button size="lg" className="min-h-[48px] w-full" onClick={() => { setError(null); setPhase('consent'); }}>
                <Icon name="refresh" className="text-[18px]" /> Rejoin session
              </Button>
              <Button variant="outline" size="lg" className="min-h-[48px] w-full" onClick={() => { setError(null); setPhase('loading'); void sessionQuery.refetch(); }}>
                Retry connection
              </Button>
            </>
          )}
          {phase === 'error' && !sessionQuery.isSuccess && (
            <Button size="lg" className="min-h-[48px] w-full" onClick={() => { setError(null); setPhase('loading'); void sessionQuery.refetch(); }}>
              <Icon name="refresh" className="text-[18px]" /> Retry connection
            </Button>
          )}
          {phase === 'active' && (
            <>
              <Button size="lg" className="min-h-[48px] w-full" disabled>
                <Icon name="bolt" className="text-[18px]" /> Participating in Computing
              </Button>
              <Button
                variant="destructive"
                size="lg"
                className="min-h-[48px] w-full"
                onClick={() => void disconnect()}
                disabled={disconnecting}
              >
                {disconnecting ? 'Disconnecting…' : 'Disconnect'}
              </Button>
            </>
          )}
          <p className="flex items-center justify-center gap-1.5 text-center font-mono text-mono-sm text-on-surface-variant">
            <Icon name={online ? 'wifi' : 'wifi_off'} className="text-[14px]" />
            Compute runs locally in your browser
          </p>
        </footer>
      </div>
    </div>
  );
}

function CapabilityList({ caps, compact }: { caps: Capabilities; compact?: boolean }) {
  const rows: Array<{ label: string; value: string; ok: boolean | null }> = [
    { label: 'Web Worker', value: caps.webWorker ? 'Supported' : 'NOT supported', ok: caps.webWorker },
    { label: 'WebAssembly', value: caps.webAssembly ? 'Supported' : 'Not detected', ok: caps.webAssembly },
    { label: 'WebGPU', value: caps.webGpu ? 'Detected — not used; CPU Web Worker executes' : 'Not detected — CPU Web Worker executes', ok: caps.webGpu },
    { label: 'CPU cores', value: caps.hardwareConcurrency === null ? 'Not reported by browser' : String(caps.hardwareConcurrency), ok: null },
    { label: 'Memory', value: caps.deviceMemoryGb !== null ? `~${caps.deviceMemoryGb} GB` : 'Not reported by browser', ok: null },
    {
      label: 'Battery',
      value: caps.batteryLevel !== null ? `${Math.round(caps.batteryLevel * 100)}%${caps.batteryCharging ? ' (charging)' : ''}` : 'Not reported by browser',
      ok: null,
    },
  ];
  return (
    <div className={compact ? 'font-body text-body-sm' : 'font-body text-body-md'}>
      {rows.map((r) => (
        <div key={r.label} className="flex items-center justify-between gap-gutter-md border-b border-outline-variant py-2 last:border-0">
          <span className="text-on-surface-variant">{r.label}</span>
          {r.ok === null ? (
            <span className="font-mono text-mono-sm tabular-nums text-on-surface">{r.value}</span>
          ) : (
            <Badge variant={r.ok ? 'success' : 'muted'}>
              <Icon name={r.ok ? 'check_circle' : 'cancel'} className="text-[14px]" />
              {r.value}
            </Badge>
          )}
        </div>
      ))}
    </div>
  );
}
