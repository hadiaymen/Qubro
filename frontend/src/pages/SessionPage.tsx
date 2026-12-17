import { useEffect, useMemo, useRef, useState, lazy, Suspense } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api, ApiError } from '../services/api';
import { FRONTEND_ORIGIN } from '../lib/env';
import { useQubro } from '../store/qubro';
import { Button } from '../components/ui/button';
import { Alert, Progress, Tabs, TabsContent, TabsList, TabsTrigger } from '../components/ui/primitives';
import { SessionQr } from '../components/qr/SessionQr';
import { NodeList, TaskTable } from '../components/dashboard/NodeList';
import { ThroughputChart, WorkloadChart, overallThroughput, workloadByNode } from '../components/dashboard/Charts';
import { EmptyState, MonoPill, SectionPill, StatCard } from '../components/common/AppShell';
import { Icon } from '../components/common/Icon';
import { LiveBadge, SessionStatusBadge, StatusDot } from '../components/common/Status';
import { cn, copyText, formatBytes, formatNumber } from '../lib/utils';
import {
  splitBatches, float32ToBase64, transformVertices, maxAbsDiff,
  FLOAT_TOLERANCE, RESOURCE_LIMITS,
} from '@qubro/shared';
import { reconstructVertices, reconstructionKey, reconstructionReady } from '../lib/reconstruction';
import type { ResourceMode, TaskPayload } from '@qubro/shared';

const ModelViewer = lazy(() => import('../components/models/ModelViewer').then((m) => ({ default: m.ModelViewer })));
const CompareViewer = lazy(() => import('../components/models/CompareViewer').then((m) => ({ default: m.CompareViewer })));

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
  const hh = String(Math.floor(s / 3600)).padStart(2, '0');
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

function transformSummary(t: ReturnType<typeof useQubro.getState>['transform']): string {
  if (t.type === 'scale') return `scale ${t.scale?.[0]?.toFixed(2)}×`;
  if (t.type === 'rotate') return `rotate Y ${(t.rotate?.y ?? 0).toFixed(2)} rad`;
  if (t.type === 'translate') return `translate X ${t.translate?.[0] ?? 0}`;
  return 'custom 4×4 matrix';
}

/**
 * Session route in the export language: QR pairing, node management,
 * live computation and results as ?tab= views, plus a Session view for
 * the task queue. All state is live store state fed by REST + Socket.IO.
 */
export function SessionPage() {
  const { id } = useParams<{ id: string }>();
  const session = useQubro((s) => s.session);
  const joinToken = useQubro((s) => s.joinToken);
  const hostToken = useQubro((s) => s.hostToken);
  const tokens = { hostToken: hostToken ?? undefined, joinToken: joinToken ?? undefined };
  const nodes = useQubro((s) => s.nodes);
  const tasks = useQubro((s) => s.tasks);
  const activity = useQubro((s) => s.activity);
  const model = useQubro((s) => s.model);
  const transform = useQubro((s) => s.transform);
  const resourceMode = useQubro((s) => s.resourceMode);
  const setResourceMode = useQubro((s) => s.setResourceMode);
  const taskPayloads = useQubro((s) => s.taskPayloads);
  const results = useQubro((s) => s.results);
  const setNodes = useQubro((s) => s.setNodes);
  const setTasks = useQubro((s) => s.setTasks);
  const setTasksAndPayloads = useQubro((s) => s.setTasksAndPayloads);
  const addActivity = useQubro((s) => s.addActivity);
  const setSession = useQubro((s) => s.setSession);
  const [error, setError] = useState<string | null>(null);
  const [distributing, setDistributing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [reconstructing, setReconstructing] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  // Unknown ?tab= values used to render no panel at all; fall back to pairing.
  const rawTab = searchParams.get('tab') ?? 'pairing';
  const tab = ['pairing', 'nodes', 'live', 'results', 'session'].includes(rawTab) ? rawTab : 'pairing';
  const setTab = (v: string) => setSearchParams({ tab: v }, { replace: true });

  const authed = !!id && (!!hostToken || !!joinToken);
  const sessionQuery = useQuery({ queryKey: ['session', id], queryFn: () => api.getSession(id!, tokens), enabled: authed, retry: 1 });
  const nodesQuery = useQuery({ queryKey: ['nodes', id], queryFn: () => api.getNodes(id!, tokens), enabled: authed, retry: 1, refetchInterval: 5000 });
  const tasksQuery = useQuery({ queryKey: ['tasks', id], queryFn: () => api.getTasks(id!, tokens), enabled: authed, retry: 1, refetchInterval: 3000 });

  useEffect(() => { if (sessionQuery.data) setSession(sessionQuery.data, joinToken); }, [sessionQuery.data, setSession, joinToken]);
  useEffect(() => { if (nodesQuery.data) setNodes(nodesQuery.data); }, [nodesQuery.data, setNodes]);
  useEffect(() => { if (tasksQuery.data) setTasks(tasksQuery.data); }, [tasksQuery.data, setTasks]);

  const current = sessionQuery.data ?? session;
  const countdown = useCountdown(current?.expiresAt);
  // Join URL carries both the session id (needed for POST /sessions/:id/join)
  // and the join token, separated by a dot. There is no token->session lookup
  // endpoint on the backend, so the token alone cannot resolve the session.
  const joinUrl = joinToken && id ? `${FRONTEND_ORIGIN}/join/${id}.${joinToken}` : null;
  const completed = tasks.filter((t) => t.status === 'completed').length;
  const processing = tasks.filter((t) => t.status === 'processing' || t.status === 'assigned').length;
  const pending = tasks.filter((t) => t.status === 'pending').length;
  const failed = tasks.filter((t) => t.status === 'failed').length;
  const requeued = tasks.filter((t) => t.status === 'requeued').length;
  const progress = tasks.length > 0 ? Math.round((completed / tasks.length) * 100) : 0;
  const verticesDone = tasks.filter((t) => t.status === 'completed').reduce((s, t) => s + t.vertexCount, 0);
  const verticesTotal = tasks.reduce((s, t) => s + t.vertexCount, 0);
  const throughput = overallThroughput(tasks);
  const contributions = useMemo(() => workloadByNode(tasks, nodes), [tasks, nodes]);

  // Ready only when every task has BOTH its result and the payload the host
  // sent. A fast node's result can arrive over Socket.IO before
  // startDistribution()'s POSTs resolve and the payloads are recorded;
  // reconstructing then used to skip the payload-less batch, zero-fill it,
  // and never re-run (the effect depended only on a results boolean).
  const readyToReconstruct = useMemo(
    () => reconstructionReady(tasks, taskPayloads, results),
    [tasks, taskPayloads, results],
  );
  // One attempt per (task set, results) identity, so polling/socket updates
  // that change array identities don't re-reconstruct the same run, while a
  // new distribution still does.
  const reconstructionAttemptRef = useRef<string | null>(null);

  // Reconstruct once every task has a result and payload: validate each
  // result against its payload (checksum + spot-check), place vertices at
  // their offsets in order, then compare against a local execution.
  useEffect(() => {
    if (!readyToReconstruct || !model) return;
    const key = reconstructionKey(tasks, results);
    if (reconstructionAttemptRef.current === key) return;
    reconstructionAttemptRef.current = key;
    const modelAtStart = model;
    setReconstructing(true);
    void (async () => {
      try {
        const out = await reconstructVertices(modelAtStart.vertices.length, tasks, taskPayloads, results);
        // Model swapped mid-reconstruction: don't stamp this run's output
        // onto the new model; clear the attempt so a later update retries.
        if (useQubro.getState().model !== modelAtStart) {
          if (reconstructionAttemptRef.current === key) reconstructionAttemptRef.current = null;
          return;
        }
        const local = transformVertices(modelAtStart.vertices, transform);
        const maxDiff = maxAbsDiff(out, local);
        useQubro.getState().setTransformed(out, {
          maxDiff,
          withinTolerance: maxDiff <= FLOAT_TOLERANCE,
          checkedAt: new Date().toISOString(),
        });
        addActivity('task:completed', `Reconstructed ${formatNumber(modelAtStart.stats.vertices)} vertices; distributed-vs-local max diff ${maxDiff.toExponential(2)}`);
      } catch (e) {
        // Missing payload/result or failed validation: fail loudly, never
        // present a zero-filled partial output as the reconstructed model.
        setError((e as Error).message);
      } finally {
        setReconstructing(false);
      }
    })();
  }, [readyToReconstruct, tasks, taskPayloads, results, model, transform, addActivity]);

  async function startDistribution() {
    if (!id || !model || !hostToken) {
      setError('Load a GLB model first (Model page), then start distribution from its session. (Host token required — create the session in this browser tab.)');
      return;
    }
    const onlineNodes = nodes.filter((n) => n.status !== 'offline');
    if (onlineNodes.length === 0) {
      setError('No online nodes connected yet — scan the QR code with a phone first (offline nodes cannot take tasks). You can still run the local baseline from the Model page.');
      return;
    }
    setError(null);
    setDistributing(true);
    // Switch to Live immediately, not when the POSTs resolve: a fast run
    // can finish (and the user move on to Results) while creation is still
    // in flight, and the late completion must not yank them back to Live.
    setTab('live');
    try {
      const vertexCount = model.stats.vertices;
      // Batch size follows the mode this session was CREATED with: that is
      // the per-node vertex cap the scheduler enforces for the session, so
      // a larger selected mode must not produce batches no node may take.
      // The resource-mode control applies to the next new session.
      const limits = RESOURCE_LIMITS[current?.resourceMode ?? resourceMode];
      const batches = splitBatches(vertexCount, limits.maxVerticesInFlightPerNode);
      // The backend creates ONE task per POST, so each batch is its own call.
      const created = await Promise.all(
        batches.map(async (b, i) => {
          const payload: TaskPayload = {
            taskId: `task-${Date.now()}-${i}`,
            sessionId: id,
            operation: 'vertex-transform',
            vertexOffset: b.vertexOffset,
            vertexCount: b.vertexCount,
            transform,
            data: float32ToBase64(model.vertices.subarray(b.vertexOffset * 3, (b.vertexOffset + b.vertexCount) * 3)),
          };
          const task = await api.createTask(
            { sessionId: id, vertexOffset: b.vertexOffset, vertexCount: b.vertexCount, transform, data: payload.data },
            hostToken,
          );
          return { task, payload: { ...payload, taskId: task.id } };
        }),
      );
      const byId: Record<string, TaskPayload> = {};
      for (const c of created) byId[c.task.id] = c.payload;
      // One atomic store update: a result may already have arrived over
      // Socket.IO while these POSTs were in flight, and no render may ever
      // observe the tasks without their payloads (reconstruction race).
      setTasksAndPayloads(created.map((c) => c.task), byId);
      addActivity('task:assigned', `Distributed ${created.length} batches (${formatNumber(vertexCount)} vertices) to ${onlineNodes.length} online node(s)`);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : (e as Error).message);
    } finally {
      setDistributing(false);
    }
  }

  async function revoke() {
    if (!id || !hostToken) return;
    if (!window.confirm('Revoke this session? All nodes will be disconnected and the join link will stop working.')) return;
    try {
      await api.revokeSession(id, hostToken);
      addActivity('session:ended', `Session ${current?.code ?? id} revoked`);
      setSession(null, null);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : (e as Error).message);
    }
  }

  function downloadTransformed() {
    if (!model?.transformedVertices) return;
    const blob = new Blob([model.transformedVertices.buffer as ArrayBuffer], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${model.name.replace(/\.glb$/i, '')}-transformed-vertices.f32.bin`;
    a.click();
    URL.revokeObjectURL(url);
  }

  if (!id) return <Alert tone="danger">No session id in the URL.</Alert>;
  if (!authed) return <Alert tone="warning">This session was opened without its host/join token (tokens live in this browser tab's session storage and are shown once at creation). Reopen it from the dashboard in the tab where the session was created, or create a new session.</Alert>;
  if (sessionQuery.isError) return <Alert tone="danger">Could not load session {id}: {(sessionQuery.error as Error).message}. Is the backend running?</Alert>;
  if (!current) return <p className="font-body text-body-sm text-on-surface-variant">Loading session…</p>;

  const limits = RESOURCE_LIMITS[resourceMode];
  const comparison = model?.comparison;

  const online = nodes.filter((n) => n.status !== 'offline').length;
  const disconnected = nodes.length - online;
  const totalCores = nodes.reduce((s, n) => s + n.capabilities.hardwareConcurrency, 0);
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

  const resourceControl = (
    <div className="flex flex-wrap items-center gap-gutter-md">
      <div className="inline-flex rounded-lg border border-outline-variant bg-surface-container-low p-gutter-xs" role="radiogroup" aria-label="Resource mode">
        {MODES.map((m) => (
          <button
            key={m.value}
            type="button"
            role="radio"
            aria-checked={resourceMode === m.value}
            onClick={() => setResourceMode(m.value)}
            className={cn(
              'rounded-sm px-3 py-1.5 font-label text-label-md transition-colors duration-state-change',
              resourceMode === m.value ? 'bg-surface-container text-on-surface shadow-sm' : 'text-on-surface-variant hover:text-on-surface',
            )}
          >
            {m.label}
          </button>
        ))}
      </div>
      <p className="font-body text-body-sm text-on-surface-variant">
        <span className="font-mono text-mono-sm tabular-nums text-on-surface">
          {limits.maxConcurrentTasksPerNode} tasks, {formatNumber(limits.maxVerticesInFlightPerNode)} vertices in flight
        </span>{' '}
        per node in the selected mode. This session runs as {current.resourceMode} (
        {RESOURCE_LIMITS[current.resourceMode].maxConcurrentTasksPerNode} tasks,{' '}
        {formatNumber(RESOURCE_LIMITS[current.resourceMode].maxVerticesInFlightPerNode)} vertices in flight per node);
        changing the mode here applies to the next new session.
      </p>
    </div>
  );

  const startButton = (
    <Button onClick={() => void startDistribution()} disabled={distributing || !model}>
      <Icon name="play_arrow" className="text-[18px]" /> {distributing ? 'Distributing…' : 'Start processing'}
    </Button>
  );

  return (
    <div className="flex flex-col gap-gutter-lg">
      <h1 className="sr-only">Session {current.code}</h1>
      {error && <Alert tone="danger">{error}</Alert>}
      {!model && (
        <Alert tone="warning">
          No GLB model loaded in this browser session. Load one on the{' '}
          <Link to="/dashboard/model" className="underline">GLB Workspace</Link> first — distribution needs vertices to split into batches.
        </Alert>
      )}

      {/* Session sub-view switcher (sidebar glyphs land here via ?tab=) */}
      <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList aria-label="Session views">
            <TabsTrigger value="pairing">Pairing</TabsTrigger>
            <TabsTrigger value="nodes">Nodes</TabsTrigger>
            <TabsTrigger value="live">Live</TabsTrigger>
            <TabsTrigger value="results">Results</TabsTrigger>
            <TabsTrigger value="session">Session</TabsTrigger>
          </TabsList>
        </Tabs>
        <div className="flex flex-wrap items-center gap-gutter-sm">
          <MonoPill>{current.code}</MonoPill>
          <SessionStatusBadge status={current.status} />
          <LiveBadge live={processing > 0} />
        </div>
      </div>

      <Tabs value={tab} onValueChange={setTab} className="w-full">
        {/* QR pairing (export Connect a Device) */}
        <TabsContent value="pairing" className="grid grid-cols-1 items-stretch gap-gutter-lg lg:grid-cols-12">
          <section className="flex flex-col items-center justify-center gap-gutter-lg rounded-lg border border-outline-variant bg-surface-container p-gutter-lg lg:col-span-7">
            <div className="flex flex-col items-center gap-gutter-sm text-center">
              <SectionPill>Connect a Device</SectionPill>
              <h2 className="font-headline text-headline-lg text-on-surface">Scan to join this session</h2>
              <p className="max-w-md font-body text-body-md text-on-surface-variant">
                Scan the QR code using your smartphone to join this computing session.
              </p>
            </div>
            {joinUrl ? (
              <>
                <div className="rounded-lg border border-outline-variant bg-surface-container p-gutter-md">
                  <SessionQr joinUrl={joinUrl} size={224} />
                </div>
                <p className="flex flex-wrap items-center justify-center gap-gutter-sm font-body text-body-sm text-on-surface-variant">
                  <Icon name="timer" className="text-[16px]" /> Token expires in{' '}
                  <span className="font-mono text-mono-sm tabular-nums text-on-surface">{countdown}</span>
                  <span>· Session code <span className="font-mono text-mono-sm text-on-surface">{current.code}</span></span>
                </p>
                {online > 0 ? (
                  <p className="flex items-center gap-gutter-sm rounded-lg bg-surface-container-low px-3 py-2.5 font-body text-body-sm text-on-surface" role="status">
                    <Icon name="check_circle" className="text-[18px]" /> Device successfully connected to session.
                  </p>
                ) : (
                  <p className="flex items-center gap-gutter-sm rounded-lg bg-surface-container-low px-3 py-2.5 font-body text-body-sm text-on-surface-variant" role="status">
                    <Icon name="progress_activity" className="animate-spin text-[18px]" /> Waiting for device connection…
                  </p>
                )}
                <ol className="grid w-full gap-gutter-sm text-left font-body text-body-sm text-on-surface-variant sm:grid-cols-3">
                  {['Open your phone camera', 'Scan the QR code', 'Tap Join and approve participation'].map((s, i) => (
                    <li key={s} className="rounded-lg border border-outline-variant bg-surface-container-low p-gutter-md">
                      <span className="font-mono text-mono-sm text-on-surface">{i + 1}</span>
                      <span className="mt-gutter-xs block">{s}</span>
                    </li>
                  ))}
                </ol>
              </>
            ) : (
              <EmptyState
                icon="qr_code_2"
                title="Join link unavailable"
                body="This session was loaded from the backend without its join token (tokens are shown once at creation). Create a new session from the dashboard to get a fresh QR code."
              />
            )}
          </section>

          <aside className="flex flex-col justify-between gap-gutter-lg rounded-lg border border-outline-variant bg-surface-container p-gutter-lg lg:col-span-5">
            <div className="flex flex-col gap-gutter-md">
              <div className="flex items-center justify-between gap-gutter-sm">
                <span className="font-label text-label-lg uppercase text-on-surface">Session Details</span>
                <SessionStatusBadge status={current.status} />
              </div>
              <div className="flex flex-col gap-gutter-xs rounded-lg border border-outline-variant bg-surface-container-low p-gutter-md">
                <span className="font-label text-label-sm uppercase text-on-surface-variant">Session ID</span>
                <span className="font-mono text-headline-md tabular-nums text-on-surface">{current.code}</span>
              </div>
              <div className="flex flex-col gap-gutter-xs rounded-lg border border-outline-variant bg-surface-container-low p-gutter-md">
                <span className="font-label text-label-sm uppercase text-on-surface-variant">Connection URL</span>
                <span className="break-all font-mono text-mono-md text-on-surface">{joinUrl ?? 'Unavailable — join token not in this tab'}</span>
              </div>
              <div className="flex items-center justify-between gap-gutter-sm rounded-lg border border-outline-variant bg-surface-container-low p-gutter-md">
                <div>
                  <span className="block font-label text-label-sm uppercase text-on-surface-variant">Active Node Count</span>
                  <span className="font-headline text-headline-lg tabular-nums text-on-surface">
                    {online} Device{online === 1 ? '' : 's'}
                  </span>
                </div>
                {joinUrl && (
                  <a
                    href={joinUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-gutter-xs rounded-full border border-outline-variant bg-surface-container px-gutter-md py-gutter-xs font-label text-label-sm text-on-surface transition-colors duration-state-change hover:bg-surface-container-low"
                  >
                    Preview Mobile <Icon name="arrow_forward" className="text-[14px]" />
                  </a>
                )}
              </div>
              <p className="flex items-start gap-gutter-sm font-body text-body-sm text-on-surface-variant">
                <Icon name="shield" className="mt-0.5 shrink-0 text-[16px]" />
                Join tokens are hashed before storage and expire automatically. Revoking disconnects all nodes and invalidates the join link immediately.
              </p>
            </div>
            <div className="flex flex-col gap-gutter-sm">
              <Button
                size="lg"
                className="w-full"
                disabled={!joinUrl}
                onClick={() => {
                  if (!joinUrl) return;
                  void copyText(joinUrl).then((ok) => {
                    if (ok) { setCopied(true); setTimeout(() => setCopied(false), 2000); }
                    else setError('Copy failed in this browser context — select the connection URL above and copy it manually.');
                  });
                }}
              >
                <Icon name={copied ? 'check' : 'content_copy'} className="text-[18px]" /> {copied ? 'Copied!' : 'Copy Link'}
              </Button>
              <Button variant="secondary" size="lg" className="w-full" onClick={() => void revoke()} disabled={!hostToken}>
                End Session
              </Button>
              <Button variant="outline" className="w-full" onClick={() => { void tasksQuery.refetch(); void nodesQuery.refetch(); }}>
                <Icon name="refresh" className="text-[18px]" /> Refresh state
              </Button>
            </div>
          </aside>
        </TabsContent>

        {/* Node management */}
        <TabsContent value="nodes" className="flex flex-col gap-gutter-md">
          <header className="flex flex-wrap items-center justify-between gap-gutter-md rounded-lg border border-outline-variant bg-surface-container px-gutter-lg py-gutter-lg">
            <div className="flex flex-col gap-gutter-xs">
              <h2 className="font-headline text-headline-lg text-on-surface">Node Management</h2>
              <p className="font-body text-body-sm text-on-surface-variant">
                Session <span className="font-mono text-mono-sm">{current.code}</span> · {online} connected, {disconnected} disconnected
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-gutter-sm">
              <MonoPill>Total Cores: {formatNumber(totalCores)}</MonoPill>
              <Button onClick={() => setTab('pairing')}>+ Pair Node</Button>
            </div>
          </header>

          {nodes.length === 0 ? (
            <EmptyState
              icon="devices"
              title="No nodes connected — scan the QR code to add your first node"
              body="Open QUBRO on any mobile or desktop browser and scan to join this session."
              action={<Button onClick={() => setTab('pairing')}><Icon name="qr_code_2" className="text-[18px]" /> Show QR code</Button>}
            />
          ) : (
            <>
              <NodeList nodes={nodes} tasks={tasks} />
              <section aria-label="Share of completed vertices" className="rounded-lg border border-outline-variant bg-surface-container p-gutter-lg">
                <SectionPill>Share of Completed Vertices</SectionPill>
                <div className="mt-gutter-lg space-y-gutter-md">
                  {nodes.map((n) => {
                    const share = verticesDone ? Math.round(((contributions.find((c) => c.node === n.deviceLabel)?.vertices ?? 0) / verticesDone) * 100) : 0;
                    return (
                      <div key={n.id}>
                        <div className="mb-gutter-xs flex items-center gap-gutter-sm font-body text-body-md">
                          <StatusDot tone={n.status === 'offline' ? 'bad' : n.status === 'busy' ? 'assigned' : 'ok'} />
                          <span>{n.deviceLabel}</span>
                          <span className="ml-auto font-mono text-mono-sm tabular-nums text-on-surface-variant">
                            {share}% of vertices · {formatNumber(n.tasksCompleted)} tasks
                          </span>
                        </div>
                        <Progress value={share} className="h-2.5" aria-label={`${n.deviceLabel} share of completed vertices`} />
                      </div>
                    );
                  })}
                </div>
              </section>
            </>
          )}
        </TabsContent>

        {/* Live computation */}
        <TabsContent value="live" className="flex flex-col gap-gutter-md">
          <section className="grid grid-cols-2 gap-gutter-md lg:grid-cols-5" aria-label="Task totals">
            <StatCard label="Total Tasks" value={formatNumber(tasks.length)} />
            <StatCard label="Completed" value={formatNumber(completed)} />
            <StatCard label="Pending" value={formatNumber(pending + processing)} />
            <StatCard label="Failed" value={formatNumber(failed)} sub={requeued ? `${requeued} requeued` : undefined} />
            <div className="col-span-2 lg:col-span-1">
              <StatCard label="Active Nodes" value={formatNumber(online)} active />
            </div>
          </section>

          <section className="grid grid-cols-1 gap-gutter-lg lg:grid-cols-12">
            <div className="flex flex-col justify-between gap-gutter-lg rounded-lg border border-outline-variant bg-surface-container p-gutter-lg lg:col-span-8">
              <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
                <div className="flex items-center gap-gutter-sm">
                  <span aria-hidden className={cn('h-2.5 w-2.5 rounded-full bg-primary', processing > 0 && 'compute-pulse')} />
                  <h2 className="font-headline text-headline-md text-on-surface">Network Activity &amp; Throughput</h2>
                </div>
                <span className="font-mono text-mono-sm uppercase tabular-nums text-on-surface-variant">
                  {formatNumber(throughput)} Vertices/Sec
                </span>
              </div>
              <div className="flex flex-1 items-center justify-center rounded-lg border border-outline-variant bg-surface-container-low p-gutter-md">
                <div className="w-full">
                  <ThroughputChart tasks={tasks} bare />
                </div>
              </div>
              <div className="flex flex-col gap-gutter-sm">
                <div className="flex flex-wrap justify-between gap-gutter-sm">
                  <span className="font-label text-label-lg uppercase text-on-surface">
                    Vertex Transform Progress{reconstructing ? ' · Reconstructing…' : ''}
                  </span>
                  <span className="font-mono text-mono-md tabular-nums text-on-surface">{progress}%</span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full border border-outline-variant bg-surface-container-low">
                  <div className="h-full bg-primary transition-all duration-surface-enter" style={{ width: `${progress}%` }} />
                </div>
                <p className="font-mono text-mono-sm tabular-nums text-on-surface-variant">
                  {formatNumber(verticesDone)} / {formatNumber(verticesTotal)} vertices · {completed} of {tasks.length} tasks completed
                </p>
                <div className="flex flex-wrap items-center gap-gutter-sm pt-gutter-xs">
                  {startButton}
                  <Button variant="outline" onClick={() => { void tasksQuery.refetch(); void nodesQuery.refetch(); }}>
                    <Icon name="refresh" className="text-[18px]" /> Refresh
                  </Button>
                </div>
                {resourceControl}
              </div>
            </div>

            <aside className="flex flex-col justify-between gap-gutter-md rounded-lg border border-outline-variant bg-surface-container p-gutter-lg lg:col-span-4">
              <SectionPill>Task Allocation</SectionPill>
              <div className="flex flex-col gap-gutter-md">
                {nodes.length === 0 ? (
                  <p className="font-body text-body-sm text-on-surface-variant">No nodes connected yet — pair a phone to see its task allocation.</p>
                ) : (
                  nodes.map((n) => {
                    const mine = tasks.filter((t) => t.nodeId === n.id);
                    const done = mine.filter((t) => t.status === 'completed').length;
                    const pct = mine.length ? Math.round((done / mine.length) * 100) : 0;
                    return (
                      <div key={n.id} className="flex flex-col gap-gutter-xs">
                        <div className="flex justify-between gap-gutter-sm">
                          <span className="truncate font-title text-title-sm text-on-surface">{n.deviceLabel}</span>
                          <span className="font-mono text-mono-sm tabular-nums text-on-surface-variant">
                            {formatNumber(done)} / {formatNumber(mine.length)}
                          </span>
                        </div>
                        <div className="h-2.5 w-full overflow-hidden rounded-full bg-surface-container-low">
                          <div className="h-full bg-primary transition-all duration-surface-enter" style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
              <Button variant="secondary" className="w-full" onClick={() => setTab('results')}>
                View Completed Results <Icon name="arrow_forward" className="text-[16px]" />
              </Button>
            </aside>
          </section>

          <div className="grid grid-cols-1 gap-gutter-md lg:grid-cols-2">
            <WorkloadChart tasks={tasks} />
            <section aria-label="Live event log" className="rounded-lg border border-outline-variant bg-surface-container p-gutter-lg">
              <SectionPill>Live Event Log</SectionPill>
              {activity.length === 0 ? (
                <p className="mt-gutter-md flex items-center gap-gutter-sm font-body text-body-sm text-on-surface-variant">
                  <Icon name="hourglass_empty" className="text-[18px]" /> Waiting for nodes — events appear as tasks are assigned and validated.
                </p>
              ) : (
                <ul className="mt-gutter-md space-y-gutter-sm font-body text-body-md">
                  {activity.slice(0, 10).map((a) => (
                    <li key={a.id} className="flex gap-gutter-sm">
                      <Icon name="check_circle" className="mt-0.5 shrink-0 text-[16px]" />
                      <span className="flex-1">{a.message}</span>
                      <span className="shrink-0 font-mono text-mono-sm tabular-nums text-on-surface-variant">{new Date(a.at).toLocaleTimeString()}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          {model && model.transformedVertices && (
            <section aria-label="Reconstructed output" className="rounded-lg border border-outline-variant bg-surface-container p-gutter-lg">
              <SectionPill>Reconstructed Output</SectionPill>
              <div className="mt-gutter-md">
                <Suspense fallback={<p className="font-body text-body-sm text-on-surface-variant">Loading viewer…</p>}>
                  <ModelViewer url={model.objectUrl} transformedVertices={model.transformedVertices} showTransformed height={300} />
                </Suspense>
              </div>
            </section>
          )}
        </TabsContent>

        {/* Results */}
        <TabsContent value="results" className="flex flex-col gap-gutter-md">
          {!model?.transformedVertices ? (
            <EmptyState
              icon="analytics"
              title="No results yet"
              body={
                tasks.length
                  ? `Processing is ${progress}% complete (${completed}/${tasks.length} tasks). Results, validation checks and the before/after comparison appear here once every batch returns.`
                  : 'Start processing with at least one connected node — validated results and the before/after comparison will appear here.'
              }
              action={<Button onClick={() => setTab(tasks.length ? 'live' : 'pairing')}>{tasks.length ? 'Watch live processing' : 'Show QR code'}</Button>}
            />
          ) : (
            <>
              <header className="flex flex-wrap items-center justify-between gap-gutter-md rounded-lg border border-outline-variant bg-surface-container px-gutter-lg py-gutter-lg">
                <div>
                  <h2 className="font-headline text-headline-lg text-on-surface">Computation Results</h2>
                  <p className="font-mono text-mono-sm text-on-surface-variant">
                    {model.name} ·{' '}
                    {comparison
                      ? comparison.withinTolerance
                        ? 'Verified against local execution (Δ ≤ 1e-5)'
                        : 'Verification FAILED — do not trust this run'
                      : 'Reconstructed — local comparison pending'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-gutter-sm">
                  <Button variant="secondary" asChild>
                    <Link to="/dashboard/model">Inspect Output</Link>
                  </Button>
                  <Button onClick={downloadTransformed}>
                    <Icon name="download" className="text-[18px]" /> Download Vertices (.bin)
                  </Button>
                </div>
              </header>

              <div className="grid grid-cols-1 gap-gutter-lg lg:grid-cols-12">
                <section className="flex flex-col justify-between gap-gutter-md rounded-lg border border-outline-variant bg-surface-container p-gutter-lg lg:col-span-5">
                  <SectionPill>Run Summary</SectionPill>
                  <div className="flex flex-col gap-gutter-sm">
                    {(
                      [
                        ['TOTAL DURATION', durationLabel],
                        ['THROUGHPUT', `${formatNumber(throughput)} vertices/sec`],
                        ['CHUNKS VERIFIED', `${formatNumber(Object.keys(results).length)} / ${formatNumber(tasks.length)}`],
                        ['VERTICES TRANSFORMED', formatNumber(model.stats.vertices)],
                        ['OUTPUT SIZE', formatBytes(model.transformedVertices.byteLength)],
                        ['MAX DIFF VS LOCAL', comparison ? comparison.maxDiff.toExponential(2) : '—'],
                      ] as Array<[string, string]>
                    ).map(([label, value]) => (
                      <div key={label} className="flex justify-between gap-gutter-sm rounded-lg border border-outline-variant bg-surface-container-low p-gutter-md">
                        <span className="font-label text-label-sm text-on-surface-variant">{label}</span>
                        <span className="font-mono text-mono-md tabular-nums text-on-surface">{value}</span>
                      </div>
                    ))}
                  </div>
                  <p className="font-body text-body-sm text-on-surface-variant">
                    The download is the raw Float32 vertex buffer (x, y, z per vertex) exactly as reconstructed — QUBRO does not yet repackage it as a GLB.
                  </p>
                </section>

                <section className="flex flex-col justify-between gap-gutter-md rounded-lg border border-outline-variant bg-surface-container p-gutter-lg lg:col-span-7">
                  <SectionPill>Node Contribution</SectionPill>
                  <div className="flex flex-col gap-gutter-sm">
                    {contributions.length === 0 ? (
                      <p className="font-body text-body-sm text-on-surface-variant">No per-node completions recorded yet (this output may be from the local baseline).</p>
                    ) : (
                      contributions.map((c) => {
                        const share = completed ? ((c.tasks / completed) * 100).toFixed(1) : '0.0';
                        return (
                          <div key={c.node} className="flex items-center justify-between gap-gutter-sm rounded-lg border border-outline-variant bg-surface-container-low px-3 py-2.5">
                            <span className="truncate font-title text-title-sm text-on-surface">{c.node}</span>
                            <span className="shrink-0 font-mono text-mono-md tabular-nums text-on-surface">
                              {formatNumber(c.tasks)} tasks · {share}%
                            </span>
                          </div>
                        );
                      })
                    )}
                  </div>
                  <div>
                    <p className="eyebrow mb-gutter-sm">Verification checks</p>
                    <ul className="space-y-gutter-sm font-body text-body-md">
                      {(
                        [
                          ['Result length matches expected vertex count', model.transformedVertices.length === model.vertices.length],
                          ['SHA-256 checksum verified for every task', tasks.length > 0 && tasks.every((t) => results[t.id])],
                          ['Spot-check: sample vertices match local execution within 1e-5', comparison?.withinTolerance ?? false],
                        ] as Array<[string, boolean]>
                      ).map(([label, ok]) => (
                        <li key={label} className="flex items-center gap-gutter-sm">
                          <Icon name={ok ? 'check_circle' : 'radio_button_unchecked'} className={cn('text-[18px]', !ok && 'text-outline')} />
                          <span className={ok ? undefined : 'text-on-surface-variant'}>{label}</span>
                          <span className="ml-auto font-mono text-mono-sm uppercase text-on-surface-variant">{ok ? 'Passed' : 'Pending'}</span>
                        </li>
                      ))}
                    </ul>
                    {comparison && (
                      <Alert tone={comparison.withinTolerance ? 'info' : 'danger'} className="mt-gutter-md">
                        Distributed vs local: max diff <span className="font-mono text-mono-sm">{comparison.maxDiff.toExponential(2)}</span> —{' '}
                        {comparison.withinTolerance ? 'distributed output matches local execution within tolerance (1e-5).' : 'EXCEEDS tolerance — do not trust this run.'}
                      </Alert>
                    )}
                  </div>
                </section>
              </div>

              <section aria-label="3D geometry comparison" className="rounded-lg border border-outline-variant bg-surface-container p-gutter-lg">
                <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
                  <SectionPill>Original vs Transformed</SectionPill>
                  <span className="font-body text-body-sm text-on-surface-variant">Drag the divider to compare the input buffer with the reconstructed output.</span>
                </div>
                <div className="mt-gutter-md">
                  <Suspense fallback={<p className="font-body text-body-sm text-on-surface-variant">Loading comparison viewer…</p>}>
                    <CompareViewer
                      original={model.vertices}
                      transformed={model.transformedVertices}
                      maxDiff={comparison?.maxDiff ?? null}
                      withinTolerance={comparison?.withinTolerance ?? null}
                    />
                  </Suspense>
                </div>
                <div className="mt-gutter-lg flex flex-wrap gap-gutter-sm">
                  <Button onClick={downloadTransformed}>
                    <Icon name="download" className="text-[18px]" /> Download transformed vertices (.bin)
                  </Button>
                  <Button variant="outline" asChild>
                    <Link to="/dashboard/model"><Icon name="view_in_ar" className="text-[18px]" /> View in 3D</Link>
                  </Button>
                  <Button variant="outline" asChild>
                    <Link to="/dashboard">Go to dashboard to start a new session</Link>
                  </Button>
                </div>
              </section>
            </>
          )}
        </TabsContent>

        {/* Session: task queue + transform + activity + controls */}
        <TabsContent value="session" className="flex flex-col gap-gutter-md">
          <header className="flex flex-wrap items-center justify-between gap-gutter-md rounded-lg border border-outline-variant bg-surface-container px-gutter-lg py-gutter-lg">
            <div className="flex flex-col gap-gutter-xs">
              <h2 className="font-headline text-headline-lg text-on-surface">
                Session <span className="font-mono">{current.code}</span>
              </h2>
              <p className="font-body text-body-sm text-on-surface-variant">
                <span className="font-mono text-mono-sm">{model?.name ?? current.modelName ?? 'No model loaded'}</span> · {nodes.length} connected worker
                {nodes.length === 1 ? '' : 's'} · Expires {new Date(current.expiresAt).toLocaleString()}
              </p>
            </div>
            <div className="flex flex-wrap gap-gutter-sm">
              {startButton}
              <Button variant="destructive" onClick={() => void revoke()} disabled={!hostToken}>
                <Icon name="block" className="text-[18px]" /> Revoke session
              </Button>
            </div>
          </header>

          {resourceControl}

          <div className="grid grid-cols-1 gap-gutter-md lg:grid-cols-3">
            <section aria-label="Task queue" className="rounded-lg border border-outline-variant bg-surface-container p-gutter-lg lg:col-span-2">
              <SectionPill>Task Queue</SectionPill>
              <p className="mb-gutter-md mt-gutter-sm font-body text-body-sm text-on-surface-variant">
                Vertex-transform batches{tasks.length ? ` · ${Math.min(50, tasks.length)} / ${tasks.length} shown` : ' · generated when processing starts'}
              </p>
              <TaskTable tasks={tasks} nodes={nodes} />
            </section>
            <div className="flex flex-col gap-gutter-md">
              <section aria-label="Transform" className="rounded-lg border border-outline-variant bg-surface-container p-gutter-lg">
                <SectionPill>Transform</SectionPill>
                <div className="mt-gutter-md space-y-gutter-sm font-body text-body-md">
                  {(
                    [
                      ['Operation', transformSummary(transform)],
                      ['Batch size', `${formatNumber(RESOURCE_LIMITS[current.resourceMode].maxVerticesInFlightPerNode)} vertices / task (${current.resourceMode} session)`],
                      ['Total vertices', model ? formatNumber(model.stats.vertices) : formatNumber(current.vertexCount)],
                      ['Chunks', tasks.length ? String(tasks.length) : '—'],
                    ] as Array<[string, string]>
                  ).map(([k, v]) => (
                    <div key={k} className="flex items-center justify-between gap-gutter-sm">
                      <span className="text-on-surface-variant">{k}</span>
                      <span className="font-mono text-mono-sm tabular-nums">{v}</span>
                    </div>
                  ))}
                  <div className="pt-gutter-xs">
                    <div className="mb-gutter-xs flex justify-between font-body text-body-sm text-on-surface-variant">
                      <span>Overall mesh progress</span>
                      <span className="font-mono text-mono-sm tabular-nums">{progress}%</span>
                    </div>
                    <Progress value={progress} aria-label="Overall mesh progress" />
                  </div>
                </div>
              </section>
              <section aria-label="Session activity" className="rounded-lg border border-outline-variant bg-surface-container p-gutter-lg">
                <SectionPill>Event Log</SectionPill>
                {activity.length === 0 ? (
                  <p className="mt-gutter-md font-body text-body-sm text-on-surface-variant">No events yet — node joins and task completions will appear here.</p>
                ) : (
                  <ul className="mt-gutter-md space-y-gutter-sm font-body text-body-md">
                    {activity.slice(0, 8).map((a) => (
                      <li key={a.id} className="flex gap-gutter-md">
                        <span className="shrink-0 font-mono text-mono-sm tabular-nums text-on-surface-variant">{new Date(a.at).toLocaleTimeString()}</span>
                        <span>{a.message}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
