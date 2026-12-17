import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api, ApiError } from '../services/api';
import { detectCapabilities, deviceLabel } from '../utils/capabilities';
import { getSocket, disconnectSocket } from '../services/socket';
import { SocketEvents } from '@qubro/shared';
import type { Capabilities, NodeInfo, TaskPayload, TaskResult } from '@qubro/shared';
import { Button } from '../components/ui/button';
import { Alert } from '../components/ui/primitives';
import { Badge } from '../components/ui/badge';
import { StatusDot } from '../components/common/Status';
import { SectionPill } from '../components/common/AppShell';
import { Icon, QubroMark, deviceIcon } from '../components/common/Icon';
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
 * Mobile computing node (binding-09, 390px): exact frame/header/session/
 * current-task/footer composition; consent, loading and error states use
 * the same design language. Dummy device/percent values are real state.
 */
export function JoinPage() {
  const { token } = useParams<{ token: string }>();
  // Memoised: a fresh object every render would re-run the resolve effect
  // and flip an active node back to the consent screen.
  const parsed = useMemo(() => (token ? parseJoinParam(token) : null), [token]);
  const [phase, setPhase] = useState<Phase>('loading');
  const [error, setError] = useState<string | null>(null);
  const [caps, setCaps] = useState<Capabilities | null>(null);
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
  const phaseRef = useRef<Phase>('loading');
  phaseRef.current = phase;
  const nodeRef = useRef<NodeInfo | null>(null);
  nodeRef.current = node;
  const workerRef = useRef<Worker | null>(null);
  const joinTokenRef = useRef<string | null>(null);
  const socketRef = useRef<ReturnType<typeof getSocket> | null>(null);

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
    if (sessionQuery.isSuccess) {
      void detectCapabilities().then((c) => {
        setCaps(c);
        setPhase('consent');
      });
    }
    if (sessionQuery.isError) {
      setError(`This join link is invalid or expired: ${(sessionQuery.error as Error).message}`);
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
    const t = setInterval(() => {
      void api.heartbeat(node.id, joinTokenRef.current!).catch(() => { /* surfaces via socket disconnect */ });
    }, 15000);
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

  async function join() {
    if (!parsed || !caps || !sessionQuery.data) return;
    // Gate BEFORE registering: a browser without Web Workers must not leave
    // an orphan node on the host dashboard.
    if (!caps.webWorker) {
      setError('This browser does not support Web Workers, which Qubro needs to run workloads off the UI thread. Try a current Chrome, Edge, Firefox or Safari.');
      setPhase('error');
      return;
    }
    setPhase('joining');
    setError(null);
    let registeredNodeId: string | null = null;
    try {
      const res = await api.joinSession(parsed.sessionId, {
        joinToken: parsed.joinToken,
        deviceFingerprint: deviceFingerprint(),
        deviceLabel: deviceLabel(),
        capabilities: caps,
      });
      registeredNodeId = res.node.id;
      setNode(res.node);
      joinTokenRef.current = parsed.joinToken;

      const worker = new VertexWorker();
      workerRef.current = worker;
      worker.onmessage = (e: MessageEvent<{ ok: boolean; result?: TaskResult; taskId?: string; error?: string }>) => {
        const msg = e.data;
        if (msg.ok && msg.result) {
          // Gateway expects { taskId, joinToken, vertexCount, checksum, data }.
          socketRef.current?.emit(SocketEvents.submitResult, {
            taskId: msg.result.taskId,
            joinToken: parsed.joinToken,
            vertexCount: msg.result.vertexCount,
            checksum: msg.result.checksum,
            data: msg.result.data,
          });
          setTasksDone((n) => n + 1);
          setVerticesDone((n) => n + (msg.result?.vertexCount ?? 0));
          setCurrentTask(null);
        } else {
          socketRef.current?.emit(SocketEvents.taskFailed, { taskId: msg.taskId, error: msg.error ?? 'worker error' });
          setCurrentTask(null);
        }
      };
      worker.onerror = (ev: ErrorEvent) => {
        setError(`Worker error: ${ev.message}`);
      };

      // Node socket auth: { joinToken, nodeId }. The server then dispatches
      // pending tasks itself via task:assigned { task, deadline }.
      const socket = getSocket({ joinToken: parsed.joinToken, nodeId: res.node.id });
      socketRef.current = socket;
      const executingTaskIds = new Set<string>();
      socket.on(SocketEvents.taskAssigned, (payload: { task: TaskPayload; deadline?: string }) => {
        // Assignment can be replayed after a reconnect; never execute the
        // same task twice in this node session.
        if (executingTaskIds.has(payload.task.taskId)) return;
        executingTaskIds.add(payload.task.taskId);
        setCurrentTask(payload.task.taskId);
        // Acknowledge/start the task so the backend records Running +
        // startedAt and measures real execution time.
        socket.emit(SocketEvents.claimTask, {
          taskId: payload.task.taskId,
          joinToken: parsed.joinToken,
        });
        worker.postMessage({ task: payload.task, nodeId: res.node.id });
      });
      socket.on('connect', () => setSocketConnected(true));
      socket.on('disconnect', () => setSocketConnected(false));
      socket.on('connect_error', () => setSocketConnected(false));
      socket.on(SocketEvents.sessionEnded, () => {
        setError('The host ended this session.');
        setPhase('disconnected');
      });
      setJoinedAt(Date.now());
      setPhase('active');
    } catch (e) {
      // Registration succeeded but local setup failed: unregister so the
      // host does not wait on a node that will never take tasks.
      if (registeredNodeId) {
        await api.removeNode(registeredNodeId, { joinToken: parsed.joinToken }).catch(() => { /* best effort */ });
        setNode(null);
        joinTokenRef.current = null;
      }
      workerRef.current?.terminate();
      workerRef.current = null;
      setError(e instanceof ApiError ? e.message : (e as Error).message);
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
    setCurrentTask(null);
    setError(null);
    setPhase('disconnected');
    setDisconnecting(false);
  }

  const session = sessionQuery.data;
  const uptime = `${String(Math.floor(uptimeSec / 60)).padStart(2, '0')}:${String(uptimeSec % 60).padStart(2, '0')}`;
  const sessionProgress =
    session && session.vertexCount > 0 ? Math.min(100, Math.round((verticesDone / session.vertexCount) * 1000) / 10) : null;

  const statusPill =
    phase === 'active' ? (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-active-element px-gutter-md py-gutter-xs text-on-active-element">
        <span aria-hidden className={cn('h-2 w-2 rounded-full bg-main-bg', online && socketConnected && 'compute-pulse')} />
        <span className="font-label text-label-sm uppercase">{!online ? 'Offline' : socketConnected ? 'Connected' : 'Reconnecting…'}</span>
      </span>
    ) : phase === 'consent' || phase === 'joining' ? (
      <span className="inline-flex items-center gap-1.5 rounded-full border-2 border-dashed border-secondary-border bg-secondary-panel px-gutter-md py-gutter-xs text-primary-text">
        <span className="font-label text-label-sm uppercase">{phase === 'joining' ? 'Joining…' : 'Not Joined'}</span>
      </span>
    ) : phase === 'loading' ? (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-inactive-element px-gutter-md py-gutter-xs text-on-inactive-element">
        <span className="font-label text-label-sm uppercase">Connecting…</span>
      </span>
    ) : (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-inactive-element px-gutter-md py-gutter-xs text-on-inactive-element">
        <span className="font-label text-label-sm uppercase">{phase === 'error' ? 'Error' : 'Disconnected'}</span>
      </span>
    );

  return (
    <div className="flex min-h-screen items-stretch justify-center bg-main-bg p-gutter-md font-body text-primary-text">
      <div className="flex w-full max-w-[390px] flex-col justify-between gap-gutter-md rounded-xl border-4 border-primary-border bg-main-bg p-gutter-md">
        {/* Header (binding-09) */}
        <header className="flex items-center justify-between gap-gutter-sm rounded-lg border-4 border-primary-border bg-primary-panel p-gutter-md">
          <div className="flex items-center gap-gutter-sm">
            <div className="flex h-9 w-9 items-center justify-center rounded-full border-2 border-primary-border bg-secondary-panel p-1.5">
              <QubroMark className="h-full w-full" />
            </div>
            <div>
              <span className="block font-title text-title-sm tracking-widest text-primary-text">QUBRO</span>
              <span className="font-mono text-mono-sm uppercase text-secondary-text">Node Worker</span>
            </div>
          </div>
          {statusPill}
        </header>

        <div className="flex flex-1 flex-col gap-gutter-md">
          {phase === 'loading' && (
            <section className="flex flex-1 flex-col items-center justify-center gap-gutter-md rounded-lg border-4 border-primary-border bg-primary-panel p-gutter-md text-center">
              <Icon name="progress_activity" className="animate-spin text-[32px]" />
              <p className="font-body text-body-md text-secondary-text">Resolving join link…</p>
            </section>
          )}

          {error && phase !== 'disconnected' && <Alert tone="danger">{error}</Alert>}

          {phase === 'consent' && session && caps && (
            <>
              <section className="flex flex-col gap-gutter-sm rounded-lg border-4 border-primary-border bg-primary-panel p-gutter-md">
                <div className="flex items-center justify-between gap-gutter-sm">
                  <span className="font-label text-label-sm uppercase text-secondary-text">Active Session</span>
                  <span className="font-mono text-mono-md tabular-nums text-primary-text">{session.code}</span>
                </div>
                <div className="rounded-md border-2 border-secondary-border bg-secondary-panel p-gutter-md">
                  <p className="font-title text-title-sm text-primary-text">Join session {session.code}?</p>
                  <p className="mt-gutter-xs font-body text-body-sm text-secondary-text">
                    The host wants this device to run vertex-transformation workloads for the model “{session.modelName ?? 'unnamed model'}” (
                    {formatNumber(session.vertexCount)} vertices). Nothing runs until you approve, and you can disconnect anytime.
                  </p>
                  <p className="mt-gutter-sm font-body text-body-sm text-secondary-text">
                    Only the whitelisted <code className="font-mono text-mono-sm">vertex-transform</code> operation runs on this device, inside a Web
                    Worker. No arbitrary code is executed. Resource mode:{' '}
                    <span className="font-label text-label-lg capitalize text-primary-text">{session.resourceMode}</span>.
                  </p>
                </div>
              </section>

              <section className="rounded-lg border-4 border-primary-border bg-primary-panel p-gutter-md">
                <SectionPill>Detected Capabilities</SectionPill>
                <div className="mt-gutter-md">
                  <CapabilityList caps={caps} />
                </div>
              </section>
            </>
          )}

          {phase === 'joining' && (
            <section className="flex flex-1 flex-col items-center justify-center gap-gutter-md rounded-lg border-4 border-primary-border bg-primary-panel p-gutter-md text-center">
              <Icon name="progress_activity" className="animate-spin text-[32px]" />
              <p className="font-body text-body-md text-secondary-text">Registering this device…</p>
            </section>
          )}

          {phase === 'active' && node && (
            <>
              {/* Session + device (binding-09) */}
              <section className="flex flex-col gap-gutter-sm rounded-lg border-4 border-primary-border bg-primary-panel p-gutter-md">
                <div className="flex items-center justify-between gap-gutter-sm">
                  <span className="font-label text-label-sm uppercase text-secondary-text">Active Session</span>
                  <span className="font-mono text-mono-md tabular-nums text-primary-text">{session?.code ?? '—'}</span>
                </div>
                <div className="flex items-center justify-between gap-gutter-sm rounded-md border-2 border-secondary-border bg-secondary-panel p-gutter-md">
                  <div className="flex min-w-0 items-center gap-gutter-sm">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-active-element text-on-active-element">
                      <Icon name={deviceIcon(node.deviceLabel)} className="text-[18px]" />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate font-title text-title-sm text-primary-text">{node.deviceLabel}</p>
                      <p className="font-mono text-mono-sm text-secondary-text">
                        {caps ? `${caps.hardwareConcurrency} cores · ${caps.webWorker ? 'Web Worker' : 'No Web Worker'}` : 'Web Worker'}
                      </p>
                    </div>
                  </div>
                  <span className="shrink-0 font-mono text-mono-sm tabular-nums text-primary-text">
                    {caps?.batteryLevel !== null && caps?.batteryLevel !== undefined
                      ? `${Math.round(caps.batteryLevel * 100)}%${caps.batteryCharging ? ' ⚡' : ''}`
                      : uptime}
                  </span>
                </div>
                <p className="flex items-center gap-gutter-sm font-body text-body-sm text-secondary-text">
                  <StatusDot tone={online && socketConnected ? 'ok' : 'bad'} />
                  {!online
                    ? 'Offline — tasks will be redistributed'
                    : socketConnected
                      ? 'Connected — heartbeat every 15s'
                      : 'Socket reconnecting — tasks may be redistributed'}{' '}
                  · Uptime{' '}
                  <span className="font-mono text-mono-sm tabular-nums">{uptime}</span>
                </p>
              </section>

              {backgroundNotice && (
                <Alert tone="warning">
                  {backgroundNotice}{' '}
                  <button type="button" className="underline" onClick={() => setBackgroundNotice(null)}>Dismiss</button>
                </Alert>
              )}

              {/* Current task (binding-09) */}
              <section className="flex flex-col gap-gutter-md rounded-lg border-4 border-primary-border bg-primary-panel p-gutter-md">
                <div className="flex items-center justify-between gap-gutter-sm">
                  <SectionPill>Current Task</SectionPill>
                  <span className="font-mono text-mono-sm tabular-nums text-secondary-text">
                    {sessionProgress !== null ? `${sessionProgress}% of session vertices` : currentTask ? 'Processing' : 'Idle'}
                  </span>
                </div>
                <div className="flex flex-col gap-gutter-xs rounded-md border-2 border-secondary-border bg-secondary-panel p-gutter-md">
                  <p className="break-all font-mono text-mono-md text-primary-text">
                    {currentTask ? currentTask.slice(0, 32) : 'Awaiting task assignment'}
                  </p>
                  <p className="font-body text-body-sm text-secondary-text">
                    {currentTask
                      ? `vertex-transform · running in a Web Worker${session?.modelName ? ` · Asset: ${session.modelName}` : ''}`
                      : 'The host will dispatch batches automatically.'}
                  </p>
                </div>
                <div className="h-3 w-full overflow-hidden rounded-full border-2 border-secondary-border bg-secondary-panel">
                  <div
                    className={cn('h-full bg-active-element transition-all duration-surface-enter', currentTask && 'compute-pulse')}
                    style={{ width: `${sessionProgress ?? (currentTask ? 100 : 0)}%` }}
                  />
                </div>
                <div className="grid grid-cols-2 gap-gutter-sm">
                  <div className="rounded-md border-2 border-secondary-border bg-secondary-panel p-gutter-md text-center">
                    <p className="font-headline text-headline-md tabular-nums text-primary-text">{formatNumber(tasksDone)}</p>
                    <p className="font-label text-label-sm uppercase text-secondary-text">Completed</p>
                  </div>
                  <div className="rounded-md border-2 border-secondary-border bg-secondary-panel p-gutter-md text-center">
                    <p className="font-headline text-headline-md tabular-nums text-primary-text">{formatNumber(verticesDone)}</p>
                    <p className="font-label text-label-sm uppercase text-secondary-text">Vertices Done</p>
                  </div>
                </div>
                {caps && (
                  <details>
                    <summary className="cursor-pointer font-label text-label-sm uppercase text-secondary-text">Detected capabilities</summary>
                    <div className="mt-gutter-sm">
                      <CapabilityList caps={caps} compact />
                    </div>
                  </details>
                )}
              </section>
            </>
          )}

          {phase === 'disconnected' && (
            <section className="flex flex-1 flex-col items-center justify-center gap-gutter-sm rounded-lg border-4 border-primary-border bg-primary-panel p-gutter-md text-center">
              <Icon name="check_circle" className="text-[40px]" />
              <p className="font-title text-title-md text-primary-text">Disconnected</p>
              <p className="font-body text-body-sm text-secondary-text">
                {error ?? 'This device is no longer processing. Unfinished tasks were returned to the queue for other nodes.'}
              </p>
            </section>
          )}

          {phase === 'error' && (
            <section className="flex flex-1 flex-col items-center justify-center gap-gutter-sm rounded-lg border-4 border-primary-border bg-primary-panel p-gutter-md text-center">
              <Icon name="cancel" className="text-[40px]" />
              <p className="font-body text-body-sm text-secondary-text">Ask the host for a fresh QR code — join tokens expire.</p>
            </section>
          )}
        </div>

        {/* Footer action (binding-09) */}
        <footer className="flex flex-col gap-gutter-sm pt-gutter-xs">
          {phase === 'consent' && (
            <>
              <Button size="lg" className="min-h-[48px] w-full" onClick={() => void join()} disabled={!caps?.webWorker}>
                <Icon name="power" className="text-[18px]" /> I consent — join as a compute node
              </Button>
              {caps && !caps.webWorker && (
                <p className="text-center font-body text-body-sm text-secondary-text">
                  This browser has no Web Worker support, so it cannot join as a compute node.
                </p>
              )}
              <Button
                variant="outline"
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
          {phase === 'active' && (
            <Button size="lg" className="min-h-[48px] w-full" onClick={() => void disconnect()} disabled={disconnecting}>
              {disconnecting ? 'Disconnecting…' : 'Disconnect Node'}
            </Button>
          )}
          <p className="flex items-center justify-center gap-gutter-xs text-center font-mono text-mono-sm uppercase text-muted-text">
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
    { label: 'WebGPU', value: caps.webGpu ? 'Detected' : 'Not detected — CPU fallback', ok: caps.webGpu },
    { label: 'CPU cores', value: String(caps.hardwareConcurrency), ok: null },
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
        <div key={r.label} className="flex items-center justify-between gap-gutter-md border-b-2 border-panel-highlight py-gutter-sm last:border-0">
          <span className="text-secondary-text">{r.label}</span>
          {r.ok === null ? (
            <span className="font-mono text-mono-sm tabular-nums">{r.value}</span>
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
