import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { api, ApiError } from '../services/api';
import { API_URL, FRONTEND_ORIGIN } from '../lib/env';
import { useQubro } from '../store/qubro';
import { Button } from '../components/ui/button';
import { Alert, Progress } from '../components/ui/primitives';
import { MonoPill, SectionPill } from '../components/common/AppShell';
import { Icon, deviceIcon } from '../components/common/Icon';
import { SessionQr } from '../components/qr/SessionQr';
import { overallThroughput } from '../components/dashboard/Charts';
import { cn, copyText, formatNumber } from '../lib/utils';

/**
 * Main Dashboard (binding-01): topology panel + connected nodes on top,
 * GLB asset / session / live process below. Every value is real store /
 * backend state; the design's dummy devices, GPU loads and latencies are
 * replaced with the actual nodes, task counts and throughput.
 */
export function DashboardPage() {
  const navigate = useNavigate();
  const session = useQubro((s) => s.session);
  const joinToken = useQubro((s) => s.joinToken);
  const hostToken = useQubro((s) => s.hostToken);
  const nodes = useQubro((s) => s.nodes);
  const tasks = useQubro((s) => s.tasks);
  const activity = useQubro((s) => s.activity);
  const model = useQubro((s) => s.model);
  const resourceMode = useQubro((s) => s.resourceMode);
  const transform = useQubro((s) => s.transform);
  const socketStatus = useQubro((s) => s.socketStatus);
  const setSession = useQubro((s) => s.setSession);
  const addActivity = useQubro((s) => s.addActivity);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  // Sidebar/landing links for session views land here with ?tab= when no
  // session exists yet; say so instead of silently showing the dashboard.
  const [searchParams] = useSearchParams();
  const requestedTab = searchParams.get('tab');
  const requestedView =
    requestedTab === 'live' ? 'the live computation view'
    : requestedTab === 'nodes' ? 'connected devices'
    : requestedTab === 'pairing' ? 'QR pairing'
    : requestedTab === 'results' ? 'results'
    : null;

  const health = useQuery({ queryKey: ['health'], queryFn: api.health, retry: 1, refetchInterval: 30000 });

  const createSession = useMutation({
    mutationFn: () =>
      api.createSession({
        resourceMode,
        ...(model ? { modelName: model.name, vertexCount: model.stats.vertices, transform } : {}),
      }),
    onSuccess: (res) => {
      setSession(res.session, res.joinToken, res.hostToken);
      addActivity('session:created', `Session ${res.session.code} created`);
      navigate(`/dashboard/session/${res.session.id}?tab=pairing`);
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : (e as Error).message),
  });

  async function stopSession() {
    if (!session || !hostToken) return;
    if (!window.confirm(`Stop session ${session.code}? All nodes will be disconnected and the join link will stop working.`)) return;
    try {
      await api.revokeSession(session.id, hostToken);
      addActivity('session:ended', `Session ${session.code} stopped from dashboard`);
      setSession(null, null);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : (e as Error).message);
    }
  }

  const completed = tasks.filter((t) => t.status === 'completed').length;
  const pending = tasks.filter((t) => t.status === 'pending' || t.status === 'requeued' || t.status === 'assigned' || t.status === 'processing').length;
  const failed = tasks.filter((t) => t.status === 'failed').length;
  const online = nodes.filter((n) => n.status !== 'offline').length;
  const busy = nodes.filter((n) => n.status === 'busy').length;
  const throughput = overallThroughput(tasks);
  const progress = tasks.length ? Math.round((completed / tasks.length) * 100) : 0;
  const joinUrl = session && joinToken ? `${FRONTEND_ORIGIN}/join/${session.id}.${joinToken}` : null;
  const transformLabel =
    transform.type === 'scale'
      ? `Scale ${transform.scale?.[0]?.toFixed(2)}×`
      : transform.type === 'rotate'
        ? `Rotate Y ${(transform.rotate?.y ?? 0).toFixed(2)} rad`
        : transform.type === 'translate'
          ? `Translate X ${transform.translate?.[0] ?? 0}`
          : 'Custom matrix';

  const nodePositions: Array<{ x: number; y: number; anchor: 'start' | 'end' }> = [
    { x: 34, y: 36, anchor: 'start' },
    { x: 416, y: 36, anchor: 'start' },
    { x: 34, y: 148, anchor: 'start' },
    { x: 416, y: 148, anchor: 'start' },
  ];
  const lineEnds: Array<[number, number]> = [
    [96, 54],
    [464, 54],
    [96, 166],
    [464, 166],
  ];

  return (
    <div className="flex flex-col gap-gutter-md">
      <h1 className="sr-only">Dashboard</h1>
      {error && <Alert tone="danger">{error}</Alert>}
      {requestedView && !session && (
        <Alert tone="warning">
          Start a session first to open {requestedView} — use “Start Session” below, then pair a phone with the QR code.
        </Alert>
      )}
      {requestedView && session && (
        <Alert tone="info">
          Session {session.code} is active —{' '}
          <Link to={`/dashboard/session/${session.id}?tab=${requestedTab}`} className="underline">open {requestedView}</Link>.
        </Alert>
      )}
      {health.isError && (
        <Alert tone="warning">
          Backend at {API_URL} is not reachable right now.{' '}
          {import.meta.env.PROD
            ? 'The hosted backend may still be waking from its free-tier sleep (~1–2 min) — wait, then '
            : <>Start it locally (<code className="font-mono text-mono-sm">npm run dev:backend</code>), then </>}
          <button className="underline" onClick={() => void health.refetch()}>retry</button>.
        </Alert>
      )}

      {/* TOP ROW */}
      <div className="grid flex-1 grid-cols-1 gap-gutter-md lg:grid-cols-12">
        {/* Main computing workspace / topology */}
        <section aria-label="Main Computing Workspace" className="flex min-h-[380px] flex-col justify-between gap-gutter-md rounded-lg border-4 border-primary-border bg-primary-panel p-gutter-lg lg:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
            <div className="inline-flex items-center gap-gutter-sm rounded-full border-2 border-primary-border bg-active-element px-gutter-md py-gutter-xs text-on-active-element">
              <span className="font-label text-label-lg uppercase tracking-wider">QUBRO // {session ? session.code : 'No Session'}</span>
            </div>
            <div className="flex flex-wrap items-center gap-gutter-sm">
              <MonoPill active={health.isSuccess}>
                {health.isSuccess ? `Backend ${health.data.status}` : health.isError ? 'Backend Offline' : 'Backend …'}
              </MonoPill>
              <MonoPill>{online} Nodes</MonoPill>
              <MonoPill>{progress}% Complete</MonoPill>
              <MonoPill>{formatNumber(throughput)} Vert/S</MonoPill>
            </div>
          </div>

          <div className="flex flex-1 items-center justify-center py-gutter-md">
            <svg viewBox="0 0 560 220" className="h-auto w-full max-w-[520px]" role="img" aria-label="Distributed GLB mesh compute topology">
              <circle cx="280" cy="110" r="88" fill="none" stroke="#686868" strokeWidth="2" strokeDasharray="6 6" />
              {nodes.slice(0, 4).map((n, i) => (
                <line
                  key={n.id}
                  x1="280"
                  y1="110"
                  x2={lineEnds[i][0]}
                  y2={lineEnds[i][1]}
                  stroke={n.status === 'offline' ? '#858585' : '#D5D5D5'}
                  strokeWidth={n.status === 'offline' ? 2 : 2.5}
                  strokeDasharray={n.status === 'offline' ? '4 4' : undefined}
                />
              ))}
              <polygon points="280,52 332,82 332,138 280,168 228,138 228,82" fill="#252525" stroke="#F0F0F0" strokeWidth="3.5" />
              <polyline points="228,82 280,112 332,82" fill="none" stroke="#F0F0F0" strokeWidth="2.5" />
              <line x1="280" y1="112" x2="280" y2="168" stroke="#F0F0F0" strokeWidth="2.5" />
              <circle cx="280" cy="110" r="7" fill="#EEEEEE" />
              {nodes.length === 0 && (
                <text x="280" y="205" textAnchor="middle" fill="#B8B8B8" fontFamily="Source Code Pro, monospace" fontSize="11">
                  NO NODES CONNECTED
                </text>
              )}
              {nodes.slice(0, 4).map((n, i) => {
                const p = nodePositions[i];
                const offline = n.status === 'offline';
                return (
                  <g key={n.id}>
                    <rect x={p.x} y={p.y} width="110" height="36" rx="18" fill={offline ? '#303030' : '#383838'} stroke={offline ? '#686868' : '#F0F0F0'} strokeWidth={offline ? 2 : 2.5} />
                    <circle cx={p.x + 18} cy={p.y + 18} r="5" fill={offline ? '#858585' : '#EEEEEE'} />
                    <text x={p.x + 32} y={p.y + 22} fill={offline ? '#B8B8B8' : '#F5F5F5'} fontFamily="Source Code Pro, monospace" fontSize="11">
                      {n.deviceLabel.slice(0, 12).toUpperCase()}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-gutter-md">
            <div className="inline-flex items-center gap-gutter-sm rounded-full bg-active-element px-gutter-md py-gutter-xs text-on-active-element">
              <span aria-hidden className={cn('h-2 w-2 rounded-full bg-main-bg', busy > 0 && 'compute-pulse')} />
              <span className="font-label text-label-lg uppercase">
                {tasks.length ? `Computing ${completed}/${tasks.length} Tasks` : session ? 'Awaiting Tasks' : 'Idle'}
              </span>
            </div>
            <div className="flex items-center gap-gutter-sm">
              <span className="font-mono text-mono-sm uppercase tabular-nums text-secondary-text">
                {formatNumber(completed)} / {formatNumber(tasks.length)} Chunks
              </span>
              <div className="h-1.5 w-20 overflow-hidden rounded-full border border-secondary-border bg-secondary-panel">
                <div className="h-full bg-active-element transition-all duration-surface-enter" style={{ width: `${progress}%` }} />
              </div>
            </div>
          </div>
        </section>

        {/* Connected computing nodes */}
        <section aria-label="Connected Computing Nodes" className="flex flex-col justify-between gap-gutter-md rounded-lg border-4 border-primary-border bg-primary-panel p-gutter-lg lg:col-span-4">
          <div className="flex items-center justify-between gap-gutter-sm">
            <SectionPill>Connected Nodes</SectionPill>
            <span className="font-mono text-mono-sm uppercase tabular-nums text-secondary-text">
              {online} / {nodes.length} Active
            </span>
          </div>

          <div className="flex flex-col gap-gutter-sm">
            {nodes.length === 0 ? (
              <p className="rounded-full border-2 border-dashed border-secondary-border bg-secondary-panel px-gutter-md py-gutter-md text-center font-body text-body-sm text-secondary-text">
                No nodes connected yet — start a session and scan the QR code with a phone.
              </p>
            ) : (
              nodes.slice(0, 5).map((n) => {
                const highlighted = n.status === 'busy';
                const offline = n.status === 'offline';
                return (
                  <div
                    key={n.id}
                    className={cn(
                      'flex items-center justify-between gap-gutter-sm rounded-full border-2 px-gutter-md py-gutter-sm',
                      highlighted
                        ? 'border-primary-border bg-active-element text-on-active-element'
                        : offline
                          ? 'border-inactive-element bg-secondary-panel'
                          : 'border-secondary-border bg-secondary-panel',
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-gutter-sm">
                      <span
                        className={cn(
                          'flex h-8 w-8 shrink-0 items-center justify-center rounded-full',
                          highlighted ? 'bg-main-bg text-on-main-bg' : offline ? 'bg-inactive-element text-on-inactive-element' : 'bg-active-element text-on-active-element',
                        )}
                      >
                        <Icon name={deviceIcon(n.deviceLabel)} className="text-[18px]" />
                      </span>
                      <div className="min-w-0">
                        <p className="truncate font-title text-title-sm">{n.deviceLabel}</p>
                        <p className={cn('font-mono text-mono-sm tabular-nums', highlighted ? 'opacity-80' : 'text-secondary-text')}>
                          {n.status === 'busy' ? 'Processing' : offline ? 'Offline' : 'Idle'} · {formatNumber(n.tasksCompleted)} tasks
                        </p>
                      </div>
                    </div>
                    <span
                      aria-hidden
                      className={cn('h-2.5 w-2.5 shrink-0 rounded-full', highlighted ? 'bg-main-bg compute-pulse' : offline ? 'bg-muted-text' : 'bg-active-element')}
                    />
                  </div>
                );
              })
            )}
            {nodes.length > 5 && (
              <p className="text-center font-mono text-mono-sm uppercase text-secondary-text">+{nodes.length - 5} more nodes</p>
            )}
          </div>

          {session ? (
            <Link
              to={`/dashboard/session/${session.id}?tab=nodes`}
              className="w-full rounded-full border-2 border-primary-border bg-active-element px-gutter-md py-gutter-sm text-center font-label text-label-lg text-on-active-element transition-colors duration-state-change hover:bg-secondary-border"
            >
              Manage Nodes
            </Link>
          ) : (
            <Button className="w-full" onClick={() => { setError(null); createSession.mutate(); }} disabled={createSession.isPending}>
              {createSession.isPending ? 'Creating…' : 'Start Session'}
            </Button>
          )}
        </section>
      </div>

      {/* BOTTOM ROW */}
      <div className="grid grid-cols-1 gap-gutter-md lg:grid-cols-12">
        {/* Uploaded GLB model */}
        <section aria-label="Uploaded GLB Model" className="flex min-h-[260px] flex-col justify-between gap-gutter-md rounded-lg border-4 border-primary-border bg-primary-panel p-gutter-lg lg:col-span-5">
          <div className="flex items-start justify-between gap-gutter-sm">
            <div className="flex min-w-0 flex-col gap-gutter-xs">
              <SectionPill>GLB Asset</SectionPill>
              <span className="truncate font-mono text-mono-md text-primary-text">{model?.name ?? session?.modelName ?? 'No model loaded'}</span>
            </div>
            <MonoPill>{model ? 'Ready' : 'Empty'}</MonoPill>
          </div>

          <div className="grid grid-cols-2 items-center gap-gutter-md rounded-md border-2 border-secondary-border bg-secondary-panel p-gutter-md">
            <div className="flex h-24 items-center justify-center rounded-[12px] border-2 border-inactive-element bg-main-bg">
              <svg viewBox="0 0 100 80" className="h-16 w-20" aria-hidden="true">
                <polygon points="50,10 82,28 82,58 50,74 18,58 18,28" fill="none" stroke="#F0F0F0" strokeWidth="2" />
                <polyline points="18,28 50,44 82,28" fill="none" stroke="#B8B8B8" strokeWidth="1.5" />
                <line x1="50" y1="44" x2="50" y2="74" stroke="#B8B8B8" strokeWidth="1.5" />
                <circle cx="50" cy="44" r="3" fill="#EEEEEE" />
              </svg>
            </div>
            <div className="flex flex-col gap-gutter-xs">
              {(
                [
                  ['VERTICES', model ? formatNumber(model.stats.vertices) : '—'],
                  ['TRIANGLES', model ? formatNumber(model.stats.triangles) : '—'],
                  ['MESHES', model ? formatNumber(model.stats.meshes) : '—'],
                ] as Array<[string, string]>
              ).map(([label, value]) => (
                <div key={label} className="flex justify-between gap-gutter-sm">
                  <span className="font-label text-label-sm text-secondary-text">{label}</span>
                  <span className="font-mono text-mono-sm tabular-nums text-primary-text">{value}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between gap-gutter-md">
            <Progress value={model ? 100 : 0} className="flex-1" aria-label="Model loaded" />
            <Link to="/dashboard/model" className="inline-flex shrink-0 items-center gap-gutter-xs font-label text-label-sm uppercase text-primary-text hover:underline">
              {model ? 'Open Viewer' : 'Upload GLB'} <Icon name="arrow_forward" className="text-[14px]" />
            </Link>
          </div>
        </section>

        {/* Computing session management */}
        <section aria-label="Computing Session Management" className="flex flex-col justify-between gap-gutter-md rounded-lg border-4 border-primary-border bg-primary-panel p-gutter-lg lg:col-span-3">
          <div className="flex items-center justify-between gap-gutter-sm">
            <SectionPill>Session</SectionPill>
            <span className="font-mono text-mono-sm tabular-nums text-secondary-text">{session?.code ?? '—'}</span>
          </div>

          <div className="flex items-center justify-center">
            {joinUrl ? (
              <Link to={`/dashboard/session/${session!.id}?tab=pairing`} aria-label="Open QR pairing" className="rounded-[12px] border-2 border-primary-border bg-active-element p-gutter-sm">
                <SessionQr joinUrl={joinUrl} size={80} />
              </Link>
            ) : (
              <div className="flex h-24 w-24 items-center justify-center rounded-[12px] border-2 border-dashed border-secondary-border bg-secondary-panel" aria-label="No session QR code yet">
                <Icon name="qr_code_2" className="text-[32px] text-muted-text" />
              </div>
            )}
          </div>

          <div className="flex flex-col gap-gutter-sm rounded-md border-2 border-secondary-border bg-secondary-panel p-gutter-md">
            <div className="flex items-center justify-between gap-gutter-sm">
              <div className="min-w-0">
                <p className="truncate font-mono text-mono-sm text-primary-text">{joinUrl ?? 'No active session'}</p>
                <p className="font-label text-label-sm uppercase text-secondary-text">
                  {session ? `${online} node${online === 1 ? '' : 's'} linked · expires ${new Date(session.expiresAt).toLocaleTimeString()}` : 'Start a session to pair phones'}
                </p>
              </div>
              {joinUrl && (
                <button
                  type="button"
                  aria-label="Copy join link"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 border-secondary-border bg-primary-panel transition-colors duration-state-change hover:bg-panel-highlight"
                  onClick={() => {
                    void copyText(joinUrl).then((ok) => {
                      if (ok) { setCopied(true); setTimeout(() => setCopied(false), 2000); }
                      else setError('Copy failed in this browser context — open QR pairing and copy the connection URL manually.');
                    });
                  }}
                >
                  <Icon name={copied ? 'check' : 'content_copy'} className="text-[16px]" />
                </button>
              )}
            </div>
            {session ? (
              <Button className="w-full" onClick={() => void stopSession()} disabled={!hostToken}>
                Stop Session
              </Button>
            ) : (
              <Button className="w-full" onClick={() => { setError(null); createSession.mutate(); }} disabled={createSession.isPending}>
                {createSession.isPending ? 'Creating…' : 'Start Session'}
              </Button>
            )}
          </div>
        </section>

        {/* Live processing information */}
        <section aria-label="Live Processing Information" className="flex flex-col justify-between gap-gutter-md rounded-lg border-4 border-primary-border bg-primary-panel p-gutter-lg lg:col-span-4">
          <div className="flex items-center justify-between gap-gutter-sm">
            <div className="flex flex-col gap-gutter-xs">
              <SectionPill>Live Process</SectionPill>
              <span className="font-mono text-mono-sm text-secondary-text">
                {transformLabel} · {progress}%
              </span>
            </div>
            <MonoPill>{socketStatus === 'connected' ? 'Online' : socketStatus}</MonoPill>
          </div>

          <div className="grid grid-cols-3 gap-gutter-sm">
            {(
              [
                ['DONE', completed, false],
                ['PENDING', pending, false],
                ['FAILED', failed, true],
              ] as Array<[string, number, boolean]>
            ).map(([label, value, dim]) => (
              <div key={label} className={cn('rounded-[12px] border-2 bg-secondary-panel p-gutter-sm text-center', dim ? 'border-inactive-element' : 'border-secondary-border')}>
                <p className={cn('font-headline text-headline-md tabular-nums', dim ? 'text-secondary-text' : 'text-primary-text')}>{formatNumber(value)}</p>
                <p className="font-label text-label-sm text-secondary-text">{label}</p>
              </div>
            ))}
          </div>

          <div className="flex flex-col gap-gutter-sm">
            <div className="flex items-center justify-between px-gutter-sm" aria-hidden>
              {[0, 1, 2, 3, 4].map((i) => {
                const filled = progress >= (i + 1) * 20;
                const current = !filled && progress >= i * 20 && tasks.length > 0;
                return current ? (
                  <span key={i} className="flex h-8 w-8 items-center justify-center rounded-full border-2 border-primary-border bg-active-element">
                    <span className="h-2.5 w-2.5 rounded-full bg-main-bg compute-pulse" />
                  </span>
                ) : (
                  <span key={i} className={cn('h-4 w-4 rounded-full', filled ? 'bg-active-element' : i === 3 ? 'bg-secondary-border' : 'bg-inactive-element')} />
                );
              })}
            </div>
            <Progress value={progress} aria-label="Overall progress" />
            {session && (
              <Link to={`/dashboard/session/${session.id}?tab=live`} className="inline-flex items-center gap-gutter-xs font-label text-label-sm uppercase text-primary-text hover:underline">
                Open live computation <Icon name="arrow_forward" className="text-[14px]" />
              </Link>
            )}
          </div>
        </section>
      </div>

      {/* Recent activity — real event log, same panel language */}
      <section aria-label="Recent activity" className="rounded-lg border-4 border-primary-border bg-primary-panel p-gutter-lg">
        <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
          <SectionPill>Recent Activity</SectionPill>
          <button
            type="button"
            aria-label="Refresh backend status"
            className="inline-flex items-center gap-gutter-xs font-label text-label-sm uppercase text-secondary-text transition-colors duration-state-change hover:text-primary-text"
            onClick={() => void health.refetch()}
          >
            <Icon name="refresh" className="text-[16px]" /> Backend {health.isSuccess ? health.data.status : health.isError ? 'unreachable' : '…'}
          </button>
        </div>
        {activity.length === 0 ? (
          <p className="mt-gutter-md font-body text-body-sm text-secondary-text">No activity yet. Session, node and task events will appear here in real time.</p>
        ) : (
          <ul className="mt-gutter-md space-y-gutter-sm font-body text-body-md">
            {activity.slice(0, 6).map((a) => (
              <li key={a.id} className="flex gap-gutter-md">
                <span className="shrink-0 font-mono text-mono-sm tabular-nums text-secondary-text">{new Date(a.at).toLocaleTimeString()}</span>
                <span>{a.message}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
