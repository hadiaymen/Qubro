import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import type { ResourceMode } from '@qubro/shared';
import { api, ApiError } from '../services/api';
import { API_URL, FRONTEND_ORIGIN } from '../lib/env';
import { useQubro } from '../store/qubro';
import { Button } from '../components/ui/button';
import { Alert, Progress } from '../components/ui/primitives';
import { Icon, deviceIcon } from '../components/common/Icon';
import { SessionQr } from '../components/qr/SessionQr';
import { WorkloadChart, overallThroughput } from '../components/dashboard/Charts';
import { cn, copyText, formatBytes, formatNumber } from '../lib/utils';

const MODES: Array<{ value: ResourceMode; label: string }> = [
  { value: 'low', label: 'Low' },
  { value: 'balanced', label: 'Balanced' },
  { value: 'high', label: 'Performance' },
];

function useCountdown(targetIso: string | undefined): string {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  if (!targetIso) return '—';
  const ms = new Date(targetIso).getTime() - now;
  if (ms <= 0) return 'expired';
  const s = Math.floor(ms / 1000);
  return [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60]
    .map((n) => String(n).padStart(2, '0'))
    .join(':');
}

/**
 * Dashboard — export composition (design/ZIP-EXPORT-DESIGN.md): header,
 * four metric cards, Computing Workload (7) + Connected Devices (5),
 * Live Processing (7) + Processing Results (5), QR connect modal.
 * Every value is real store/backend state; the export's dummy stats,
 * sample model, Simulate Join and interaction-state strip are removed.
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
  const setModel = useQubro((s) => s.setModel);
  const resourceMode = useQubro((s) => s.resourceMode);
  const setResourceMode = useQubro((s) => s.setResourceMode);
  const transform = useQubro((s) => s.transform);
  const setSession = useQubro((s) => s.setSession);
  const addActivity = useQubro((s) => s.addActivity);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  // Links for session views land here with ?tab= when no session exists
  // yet; say so instead of silently showing the dashboard.
  const [searchParams] = useSearchParams();
  const requestedTab = searchParams.get('tab');
  const requestedView =
    requestedTab === 'live' ? 'the live computation view'
    : requestedTab === 'nodes' ? 'connected devices'
    : requestedTab === 'pairing' ? 'QR pairing'
    : requestedTab === 'results' ? 'results'
    : null;

  const health = useQuery({ queryKey: ['health'], queryFn: api.health, retry: 1, refetchInterval: 30000 });
  const countdown = useCountdown(session?.expiresAt);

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
      setQrOpen(false);
      setSession(null, null);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : (e as Error).message);
    }
  }

  function downloadResult() {
    if (!model?.transformedVertices) return;
    const blob = new Blob([model.transformedVertices.buffer as ArrayBuffer], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${model.name.replace(/\.glb$/i, '')}-transformed-vertices.f32.bin`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const completed = tasks.filter((t) => t.status === 'completed').length;
  const running = tasks.filter((t) => t.status === 'processing' || t.status === 'assigned').length;
  const pending = tasks.filter((t) => t.status === 'pending' || t.status === 'requeued').length;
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
  const durationMs = (() => {
    const created = tasks.map((t) => new Date(t.createdAt).getTime()).filter(Number.isFinite);
    const done = tasks.filter((t) => t.completedAt).map((t) => new Date(t.completedAt as string).getTime()).filter(Number.isFinite);
    if (!created.length || !done.length) return null;
    return Math.max(0, Math.max(...done) - Math.min(...created));
  })();
  const durationLabel =
    durationMs === null
      ? '—'
      : `${String(Math.floor(durationMs / 60000)).padStart(2, '0')}m ${String(Math.floor((durationMs % 60000) / 1000)).padStart(2, '0')}s`;

  const metrics: Array<{ label: string; icon: string; value: string; sub: string }> = [
    {
      label: 'Connected Devices', icon: 'devices', value: formatNumber(online),
      sub: session ? `${formatNumber(nodes.length)} registered · ${session.code}` : 'Offline — no active session',
    },
    {
      label: 'Active Workers', icon: 'memory', value: formatNumber(busy),
      sub: busy > 0 ? 'Processing now' : 'Idle',
    },
    {
      label: 'Tasks Completed', icon: 'task_alt', value: formatNumber(completed),
      sub: throughput > 0 ? `${formatNumber(throughput)} vertices/sec` : tasks.length ? `of ${formatNumber(tasks.length)} batches` : 'No batches yet',
    },
    {
      label: 'Pending Tasks', icon: 'pending_actions', value: formatNumber(pending + running),
      sub: pending + running > 0 ? `${formatNumber(running)} running · ${formatNumber(pending)} queued` : 'Queue empty',
    },
  ];

  const connectDevice = () => {
    if (session && joinUrl) setQrOpen(true);
    else if (session) navigate(`/dashboard/session/${session.id}?tab=pairing`);
    else { setError(null); createSession.mutate(); }
  };

  return (
    <div className="flex flex-col gap-gutter-lg">
      {error && <Alert tone="danger">{error}</Alert>}
      {requestedView && !session && (
        <Alert tone="warning">
          Start a session first to open {requestedView} — use “New Compute Session” below, then pair a phone with the QR code.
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

      {/* Header (export) */}
      <header className="flex flex-wrap items-end justify-between gap-gutter-md">
        <div className="flex flex-col gap-gutter-xs">
          <h1 className="font-display text-display-lg-mobile text-on-surface lg:text-display-lg">Your Computing Network</h1>
          <p className="font-body text-body-md text-on-surface-variant">
            Connect devices. Distribute workloads. Compute together.
          </p>
          <p className="font-mono text-mono-sm text-on-surface-variant">
            {health.isSuccess
              ? `Backend ${health.data.status}`
              : health.isError
                ? 'Backend unreachable'
                : 'Checking backend…'}
            {session ? ` · Session ${session.code} · expires in ${countdown}` : ' · No active session'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-gutter-sm">
          <Button variant="secondary" asChild>
            <Link to="/dashboard/model"><Icon name="upload_file" className="text-[18px]" /> Upload GLB</Link>
          </Button>
          {session ? (
            <Button onClick={() => navigate(`/dashboard/session/${session.id}?tab=pairing`)}>
              <Icon name="qr_code_2" className="text-[18px]" /> Open Session
            </Button>
          ) : (
            <Button onClick={() => { setError(null); createSession.mutate(); }} disabled={createSession.isPending}>
              <Icon name="add_circle" className="text-[18px]" /> {createSession.isPending ? 'Creating…' : 'New Compute Session'}
            </Button>
          )}
        </div>
      </header>

      {/* Metric cards (export) */}
      <section aria-label="Network metrics" className="grid grid-cols-2 gap-gutter-md lg:grid-cols-4">
        {metrics.map((m) => (
          <div key={m.label} className="flex flex-col justify-between gap-gutter-sm rounded-lg border border-outline-variant bg-surface-container p-gutter-md">
            <div className="flex items-center justify-between gap-gutter-sm">
              <span className="font-label text-label-sm text-on-surface-variant">{m.label}</span>
              <Icon name={m.icon} className="text-[18px] text-on-surface-variant" />
            </div>
            <span className="font-mono text-headline-lg tabular-nums text-on-surface">{m.value}</span>
            <span className="font-body text-body-sm text-on-surface-variant">{m.sub}</span>
          </div>
        ))}
      </section>

      {/* Workspace (export 7/5) */}
      <div className="grid grid-cols-1 items-stretch gap-gutter-lg lg:grid-cols-12">
        <section aria-label="Computing Workload" className="flex flex-col gap-gutter-md rounded-lg border border-outline-variant bg-surface-container p-gutter-lg lg:col-span-7">
          <div className="flex flex-wrap items-start justify-between gap-gutter-sm">
            <div className="flex flex-col gap-gutter-xs">
              <h2 className="font-headline text-headline-md text-on-surface">Computing Workload</h2>
              <p className="font-body text-body-sm text-on-surface-variant">
                Upload a 3D GLB asset, inspect geometry, and configure distributed execution.
              </p>
            </div>
            {model && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-surface-container-low px-2.5 py-1 font-label text-label-sm text-on-surface">
                <Icon name="verified" className="text-[16px]" /> GLB Validated
              </span>
            )}
          </div>

          {model ? (
            <div className="flex items-center justify-between gap-gutter-sm rounded-lg border border-outline-variant bg-surface-container-low px-3 py-2.5">
              <span className="flex min-w-0 items-center gap-gutter-sm">
                <Icon name="view_in_ar" className="shrink-0 text-[20px] text-on-surface-variant" />
                <span className="min-w-0">
                  <span className="block truncate font-mono text-mono-md text-on-surface">{model.name}</span>
                  <span className="font-body text-body-sm text-on-surface-variant">{formatBytes(model.sizeBytes)} · Validated locally</span>
                </span>
              </span>
              <button
                type="button"
                aria-label="Remove loaded model"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded text-on-surface-variant transition-colors duration-state-change hover:bg-surface-container hover:text-on-surface"
                onClick={() => { URL.revokeObjectURL(model.objectUrl); setModel(null); }}
              >
                <Icon name="close" className="text-[18px]" />
              </button>
            </div>
          ) : (
            <Link
              to="/dashboard/model"
              className="flex flex-col items-center gap-gutter-sm rounded-lg border border-dashed border-outline-variant bg-surface-container-low px-gutter-md py-gutter-lg text-center transition-colors duration-state-change hover:border-outline"
            >
              <Icon name="deployed_code" className="text-[32px] text-on-surface-variant" />
              <span className="font-title text-title-sm text-on-surface">Upload your 3D model</span>
              <span className="font-body text-body-sm text-on-surface-variant">Drop a GLB file here or browse files.</span>
              <span className="mt-gutter-xs inline-flex items-center gap-gutter-sm rounded border border-outline-variant bg-surface-container px-gutter-md py-2 font-label text-label-lg text-on-surface">
                Browse Files
              </span>
            </Link>
          )}

          <div className="flex min-h-[180px] flex-col items-center justify-center gap-gutter-sm rounded-lg border border-outline-variant bg-surface-container-low p-gutter-md text-center">
            <Icon name="3d_rotation" className="text-[32px] text-on-surface-variant" />
            {model ? (
              <>
                <p className="font-body text-body-sm text-on-surface-variant">
                  {model.name} is loaded and validated. Orbit, wireframe and bounds controls live in the GLB workspace.
                </p>
                <Button variant="secondary" size="sm" asChild>
                  <Link to="/dashboard/model"><Icon name="visibility" className="text-[16px]" /> Open 3D Viewer</Link>
                </Button>
              </>
            ) : (
              <p className="font-body text-body-sm text-on-surface-variant">
                3D model preview will appear here once a GLB file is uploaded.
              </p>
            )}
          </div>

          <dl className="grid grid-cols-3 gap-gutter-sm">
            {(
              [
                ['Vertices', model ? formatNumber(model.stats.vertices) : '—'],
                ['Triangles', model ? formatNumber(model.stats.triangles) : '—'],
                ['Meshes', model ? formatNumber(model.stats.meshes) : '—'],
              ] as Array<[string, string]>
            ).map(([label, value]) => (
              <div key={label} className="flex flex-col gap-gutter-xs rounded-lg border border-outline-variant bg-surface-container-low px-3 py-2">
                <dt className="font-label text-label-sm text-on-surface-variant">{label}</dt>
                <dd className="font-mono text-mono-md tabular-nums text-on-surface">{value}</dd>
              </div>
            ))}
          </dl>

          <div className="grid gap-gutter-md sm:grid-cols-2">
            <div className="flex flex-col gap-gutter-xs">
              <label htmlFor="computation-type" className="font-label text-label-md text-on-surface-variant">Computation Type</label>
              <select
                id="computation-type"
                value="vertex-transform"
                onChange={() => undefined}
                className="w-full rounded border border-outline-variant bg-surface-container-low px-3 py-2 font-body text-body-sm text-on-surface focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
              >
                <option value="vertex-transform">Distributed Vertex Transformation · {transformLabel}</option>
                <option disabled>Mesh Normal Recomputation — unavailable</option>
                <option disabled>Vertex Displacement &amp; Smoothing — unavailable</option>
                <option disabled>Bounding Volume &amp; LOD Bake — unavailable</option>
              </select>
              <p className="font-body text-body-sm text-on-surface-variant">
                Only vertex transformation is implemented; transform details are set in the GLB workspace.
              </p>
            </div>
            <div className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md text-on-surface-variant" id="resource-mode-label">Resource Mode</span>
              <div className="grid grid-cols-3 gap-gutter-xs rounded-lg border border-outline-variant bg-surface-container-low p-gutter-xs" role="radiogroup" aria-labelledby="resource-mode-label">
                {MODES.map((m) => (
                  <button
                    key={m.value}
                    type="button"
                    role="radio"
                    aria-checked={resourceMode === m.value}
                    onClick={() => setResourceMode(m.value)}
                    className={cn(
                      'rounded-sm py-1.5 font-label text-label-md transition-colors duration-state-change',
                      resourceMode === m.value
                        ? 'bg-surface-container text-on-surface shadow-sm'
                        : 'text-on-surface-variant hover:text-on-surface',
                    )}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
              <p className="font-body text-body-sm text-on-surface-variant">Applies to new sessions.</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
            <p className="font-body text-body-sm text-on-surface-variant">
              {!model
                ? 'Upload a GLB model and connect at least one device to start.'
                : !session
                  ? 'Start creates a session, then pair a device with the QR code.'
                  : online === 0
                    ? 'Connect at least one device, then start processing in the session.'
                    : 'Ready — start processing in the live session view.'}
            </p>
            <Button
              disabled={!model || createSession.isPending}
              onClick={() => {
                if (session) navigate(`/dashboard/session/${session.id}?tab=live`);
                else { setError(null); createSession.mutate(); }
              }}
            >
              <Icon name="play_arrow" className="text-[18px]" /> {createSession.isPending ? 'Creating…' : 'Start Processing'}
            </Button>
          </div>
        </section>

        {/* Connected Devices (export 5) */}
        <section aria-label="Connected Devices" className="flex flex-col justify-between gap-gutter-md rounded-lg border border-outline-variant bg-surface-container p-gutter-lg lg:col-span-5">
          <div className="flex flex-col gap-gutter-md">
            <div className="flex flex-wrap items-start justify-between gap-gutter-sm">
              <div className="flex flex-col gap-gutter-xs">
                <h2 className="font-headline text-headline-md text-on-surface">Connected Devices</h2>
                <p className="font-body text-body-sm text-on-surface-variant">Devices participating in this computing session.</p>
              </div>
              <Button size="sm" onClick={connectDevice} disabled={createSession.isPending}>
                <Icon name="qr_code_2" className="text-[16px]" /> Connect Device
              </Button>
            </div>

            {nodes.length === 0 ? (
              <div className="flex flex-col items-center gap-gutter-sm rounded-lg border border-dashed border-outline-variant bg-surface-container-low px-gutter-md py-gutter-lg text-center">
                <Icon name="qr_code_scanner" className="text-[32px] text-on-surface-variant" />
                <p className="font-title text-title-sm text-on-surface">Your network is waiting for devices.</p>
                <p className="font-body text-body-sm text-on-surface-variant">
                  Connect a smartphone to begin distributed computing.
                </p>
                <Button variant="secondary" size="sm" onClick={connectDevice} disabled={createSession.isPending}>
                  <Icon name="qr_code_2" className="text-[16px]" /> Connect Device
                </Button>
              </div>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-outline-variant">
                <table className="w-full border-collapse font-body text-body-sm">
                  <thead>
                    <tr className="border-b border-outline-variant bg-surface-container-low text-left">
                      <th className="px-3 py-2.5 font-label text-label-md text-on-surface-variant">Device</th>
                      <th className="px-3 py-2.5 font-label text-label-md text-on-surface-variant">Status</th>
                      <th className="px-3 py-2.5 text-right font-label text-label-md text-on-surface-variant">Tasks</th>
                    </tr>
                  </thead>
                  <tbody>
                    {nodes.map((n) => (
                      <tr key={n.id} className="border-b border-outline-variant last:border-0">
                        <td className="px-3 py-2.5">
                          <span className="flex items-center gap-gutter-sm">
                            <Icon name={deviceIcon(n.deviceLabel)} className="text-[18px] text-on-surface-variant" />
                            <span className="font-title text-title-sm text-on-surface">{n.deviceLabel}</span>
                          </span>
                        </td>
                        <td className="px-3 py-2.5">
                          <span className="inline-flex items-center gap-1.5 font-label text-label-sm text-on-surface-variant">
                            <span
                              aria-hidden
                              className={cn(
                                'h-2 w-2 rounded-full',
                                n.status === 'busy'
                                  ? 'bg-status-processing compute-pulse'
                                  : n.status === 'offline'
                                    ? 'bg-status-idle'
                                    : 'bg-status-connected',
                              )}
                            />
                            {n.status === 'busy' ? 'Processing' : n.status === 'offline' ? 'Disconnected' : 'Connected'}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-mono-sm tabular-nums text-on-surface">
                          {formatNumber(n.tasksCompleted)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="flex flex-col gap-gutter-sm">
            <ul className="flex flex-wrap gap-gutter-md font-label text-label-sm text-on-surface-variant" aria-label="Status legend">
              {(
                [
                  ['Connected', 'bg-status-connected'],
                  ['Processing', 'bg-status-processing'],
                  ['Idle', 'bg-status-idle'],
                  ['Disconnected', 'bg-error-container border border-outline-variant'],
                ] as Array<[string, string]>
              ).map(([label, dot]) => (
                <li key={label} className="inline-flex items-center gap-1.5">
                  <span aria-hidden className={cn('h-2 w-2 rounded-full', dot)} /> {label}
                </li>
              ))}
            </ul>
            {session && (
              <div className="flex flex-wrap items-center justify-between gap-gutter-sm border-t border-outline-variant pt-gutter-sm">
                <span className="font-mono text-mono-sm text-on-surface-variant">
                  {session.code} · expires in {countdown}
                </span>
                <span className="flex gap-gutter-sm">
                  <Button variant="outline" size="sm" asChild>
                    <Link to={`/dashboard/session/${session.id}?tab=nodes`}>Manage Nodes</Link>
                  </Button>
                  <Button variant="destructive" size="sm" onClick={() => void stopSession()} disabled={!hostToken}>
                    Stop Session
                  </Button>
                </span>
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Live Processing (7) + Results (5) */}
      <div className="grid grid-cols-1 items-stretch gap-gutter-lg lg:grid-cols-12">
        <section aria-label="Live Processing" className="flex flex-col gap-gutter-md rounded-lg border border-outline-variant bg-surface-container p-gutter-lg lg:col-span-7">
          <div className="flex flex-wrap items-start justify-between gap-gutter-sm">
            <div className="flex flex-col gap-gutter-xs">
              <h2 className="font-headline text-headline-md text-on-surface">Live Processing</h2>
              <p className="font-body text-body-sm text-on-surface-variant">
                Real-time task progress, device distribution, and session events.
              </p>
            </div>
            <span className="font-mono text-headline-lg tabular-nums text-on-surface">{progress}%</span>
          </div>
          <Progress value={progress} aria-label="Overall progress" />
          {failed > 0 && (
            <Alert tone="danger">
              {formatNumber(failed)} task{failed === 1 ? '' : 's'} failed. The backend requeues failed batches
              automatically (max 3 retries) — no manual retry is needed.
            </Alert>
          )}
          <dl className="grid grid-cols-4 gap-gutter-sm">
            {(
              [
                ['Completed', completed],
                ['Running', running],
                ['Pending', pending],
                ['Failed', failed],
              ] as Array<[string, number]>
            ).map(([label, value]) => (
              <div key={label} className="flex flex-col gap-gutter-xs rounded-lg border border-outline-variant bg-surface-container-low px-3 py-2 text-center">
                <dd className="font-mono text-mono-md tabular-nums text-on-surface">{formatNumber(value)}</dd>
                <dt className="font-label text-label-sm text-on-surface-variant">{label}</dt>
              </div>
            ))}
          </dl>
          <div>
            <h3 className="mb-gutter-sm font-title text-title-sm text-on-surface">Workload Distribution</h3>
            <WorkloadChart tasks={tasks} bare />
          </div>
          <div>
            <div className="mb-gutter-sm flex items-center justify-between gap-gutter-sm">
              <h3 className="font-title text-title-sm text-on-surface">Activity Feed</h3>
              <button
                type="button"
                className="inline-flex items-center gap-1 font-label text-label-sm text-on-surface-variant transition-colors duration-state-change hover:text-on-surface"
                onClick={() => void health.refetch()}
              >
                <Icon name="refresh" className="text-[16px]" /> Backend {health.isSuccess ? health.data.status : health.isError ? 'unreachable' : '…'}
              </button>
            </div>
            {activity.length === 0 ? (
              <p className="font-body text-body-sm text-on-surface-variant">
                No active workload events. Start a session to monitor live task distribution.
              </p>
            ) : (
              <ul className="space-y-gutter-sm font-body text-body-sm">
                {activity.slice(0, 6).map((a) => (
                  <li key={a.id} className="flex gap-gutter-md">
                    <span className="shrink-0 font-mono text-mono-sm tabular-nums text-on-surface-variant">
                      {new Date(a.at).toLocaleTimeString()}
                    </span>
                    <span className="text-on-surface">{a.message}</span>
                  </li>
                ))}
              </ul>
            )}
            {session && (
              <Link
                to={`/dashboard/session/${session.id}?tab=live`}
                className="mt-gutter-sm inline-flex items-center gap-1 font-label text-label-md text-on-surface hover:underline"
              >
                Open live computation <Icon name="arrow_forward" className="text-[16px]" />
              </Link>
            )}
          </div>
        </section>

        <section aria-label="Processing Results" className="flex flex-col justify-between gap-gutter-md rounded-lg border border-outline-variant bg-surface-container p-gutter-lg lg:col-span-5">
          <div className="flex flex-col gap-gutter-md">
            <div className="flex flex-wrap items-start justify-between gap-gutter-sm">
              <div className="flex flex-col gap-gutter-xs">
                <h2 className="font-headline text-headline-md text-on-surface">Processing Results</h2>
                <p className="font-body text-body-sm text-on-surface-variant">Validated output summary and export controls.</p>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-surface-container-low px-2.5 py-1 font-label text-label-sm text-on-surface-variant">
                {model?.transformedVertices ? 'Ready' : tasks.length ? 'Processing' : 'Awaiting Run'}
              </span>
            </div>
            <dl className="divide-y divide-outline-variant rounded-lg border border-outline-variant bg-surface-container-low px-3">
              {(
                [
                  ['Processing status', model?.transformedVertices ? 'Complete' : tasks.length ? `${progress}% · ${completed}/${tasks.length} batches` : 'Not started'],
                  ['Total completed batches', `${formatNumber(completed)} / ${formatNumber(tasks.length)}`],
                  [
                    'Result validation',
                    model?.comparison
                      ? model.comparison.withinTolerance
                        ? `Verified vs local · Δ ${model.comparison.maxDiff.toExponential(2)}`
                        : 'FAILED tolerance check'
                      : model?.transformedVertices
                        ? 'Reconstructed — comparison pending'
                        : 'Pending',
                  ],
                  ['Processing duration', durationLabel],
                  ['Output availability', model?.transformedVertices ? `${formatBytes(model.transformedVertices.byteLength)} vertex buffer` : 'Unavailable'],
                ] as Array<[string, string]>
              ).map(([label, value]) => (
                <div key={label} className="flex items-center justify-between gap-gutter-sm py-2.5">
                  <dt className="font-label text-label-sm text-on-surface-variant">{label}</dt>
                  <dd className="text-right font-mono text-mono-sm tabular-nums text-on-surface">{value}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div className="flex flex-col gap-gutter-sm">
            {model?.transformedVertices ? (
              <Button variant="secondary" className="w-full" asChild>
                <Link to="/dashboard/model"><Icon name="visibility" className="text-[18px]" /> View Processed Model</Link>
              </Button>
            ) : (
              <Button variant="secondary" className="w-full" disabled>
                <Icon name="visibility" className="text-[18px]" /> View Processed Model
              </Button>
            )}
            <Button className="w-full" onClick={downloadResult} disabled={!model?.transformedVertices}>
              <Icon name="download" className="text-[18px]" /> Download Result
            </Button>
            {!model?.transformedVertices && (
              <p className="text-center font-body text-body-sm text-on-surface-variant">
                The transformed vertex buffer (.bin) becomes downloadable once a run completes.
              </p>
            )}
          </div>
        </section>
      </div>

      {/* QR connect modal (export) — real session QR and state only */}
      {qrOpen && session && joinUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-primary/40 p-gutter-md"
          role="dialog"
          aria-modal="true"
          aria-label="Connect a Device"
          onClick={() => setQrOpen(false)}
        >
          <div
            className="flex max-h-[92vh] w-full max-w-md flex-col gap-gutter-md overflow-y-auto rounded-xl border border-outline-variant bg-surface-container p-gutter-lg"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-gutter-sm">
              <div className="flex flex-col gap-gutter-xs">
                <h2 className="font-headline text-headline-md text-on-surface">Connect a Device</h2>
                <p className="font-body text-body-sm text-on-surface-variant">
                  Scan this QR code using your smartphone to join the computing network.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded text-on-surface-variant transition-colors duration-state-change hover:bg-surface-container-low hover:text-on-surface"
                onClick={() => setQrOpen(false)}
              >
                <Icon name="close" className="text-[20px]" />
              </button>
            </div>
            <div className="flex justify-center rounded-lg border border-outline-variant bg-surface-container p-gutter-md">
              <SessionQr joinUrl={joinUrl} size={224} />
            </div>
            {online > 0 ? (
              <p className="flex items-center gap-gutter-sm rounded-lg bg-surface-container-low px-3 py-2.5 font-body text-body-sm text-on-surface" role="status">
                <Icon name="check_circle" className="text-[18px]" />
                Device successfully connected to session. {online} device{online === 1 ? '' : 's'} online.
              </p>
            ) : (
              <p className="flex items-center gap-gutter-sm rounded-lg bg-surface-container-low px-3 py-2.5 font-body text-body-sm text-on-surface-variant" role="status">
                <Icon name="progress_activity" className="animate-spin text-[18px]" />
                Waiting for device connection…
              </p>
            )}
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
                <dt className="font-label text-label-sm text-on-surface-variant">QR expires in</dt>
                <dd className="font-mono text-mono-sm tabular-nums text-on-surface">{countdown}</dd>
              </div>
              <div className="flex items-center justify-between gap-gutter-sm py-2.5">
                <dt className="font-label text-label-sm text-on-surface-variant">Connected devices</dt>
                <dd className="font-mono text-mono-sm tabular-nums text-on-surface">{formatNumber(online)}</dd>
              </div>
            </dl>
            <div className="flex flex-wrap gap-gutter-sm">
              <Button
                variant="secondary"
                className="flex-1"
                onClick={() => {
                  void copyText(joinUrl).then((ok) => {
                    if (ok) { setCopied(true); setTimeout(() => setCopied(false), 2000); }
                    else setError('Copy failed in this browser context — copy the connection URL above manually.');
                  });
                }}
              >
                <Icon name={copied ? 'check' : 'content_copy'} className="text-[18px]" /> {copied ? 'Copied!' : 'Copy Link'}
              </Button>
              <Button variant="destructive" className="flex-1" onClick={() => void stopSession()} disabled={!hostToken}>
                End Session
              </Button>
            </div>
            <p className="font-body text-body-sm text-on-surface-variant">
              Join tokens are hashed before storage and expire automatically. There is no QR
              regeneration endpoint — end the session and create a new one for a fresh code.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
