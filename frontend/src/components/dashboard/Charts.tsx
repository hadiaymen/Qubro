import { useMemo } from 'react';
import {
  Area, AreaChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import type { NodeInfo, TaskInfo } from '@qubro/shared';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { EmptyState } from '../common/AppShell';
import { formatNumber } from '../../lib/utils';

/**
 * Charts in the export zinc palette. Every series is derived from
 * real task state only — no tasks, no chart, just the honest empty state.
 * Throughput = vertices/sec from completed tasks.
 */

export interface ThroughputPoint { t: string; verticesPerSec: number; cumulative: number }

/** Bucket completed-task vertices into fixed windows; rate = vertices / window seconds. */
export function throughputSeries(tasks: TaskInfo[], bucketSeconds = 5): ThroughputPoint[] {
  const done = tasks
    .filter((t) => t.status === 'completed' && t.completedAt)
    .map((t) => ({ at: new Date(t.completedAt as string).getTime(), vertices: t.vertexCount }))
    .filter((d) => Number.isFinite(d.at))
    .sort((a, b) => a.at - b.at);
  if (done.length === 0) return [];
  const start = done[0].at;
  const buckets = new Map<number, number>();
  for (const d of done) {
    const idx = Math.floor((d.at - start) / (bucketSeconds * 1000));
    buckets.set(idx, (buckets.get(idx) ?? 0) + d.vertices);
  }
  const maxIdx = Math.max(...buckets.keys());
  let cumulative = 0;
  const points: ThroughputPoint[] = [];
  for (let i = 0; i <= maxIdx; i++) {
    const vertices = buckets.get(i) ?? 0;
    cumulative += vertices;
    points.push({
      t: `+${i * bucketSeconds}s`,
      verticesPerSec: Math.round(vertices / bucketSeconds),
      cumulative,
    });
  }
  return points;
}

/** Overall vertices/sec across the completed span (0 when nothing has completed). */
export function overallThroughput(tasks: TaskInfo[]): number {
  const done = tasks.filter((t) => t.status === 'completed' && t.completedAt);
  if (done.length === 0) return 0;
  const times = done.map((t) => new Date(t.completedAt as string).getTime()).filter(Number.isFinite);
  const vertices = done.reduce((sum, t) => sum + t.vertexCount, 0);
  const spanSec = Math.max(1, (Math.max(...times) - Math.min(...times)) / 1000);
  return Math.round(vertices / spanSec);
}

export interface WorkloadSlice { name: string; value: number; color: string }

/** Workload distribution: vertices by task status, export zinc shades. */
export function workloadDistribution(tasks: TaskInfo[]): WorkloadSlice[] {
  const defs: Array<{ status: TaskInfo['status']; name: string; color: string }> = [
    { status: 'completed', name: 'Completed', color: '#18181B' },
    { status: 'processing', name: 'Processing', color: '#3F3F46' },
    { status: 'assigned', name: 'Assigned', color: '#71717A' },
    { status: 'pending', name: 'Pending', color: '#A1A1AA' },
    { status: 'requeued', name: 'Requeued', color: '#D4D4D8' },
    { status: 'failed', name: 'Failed', color: '#27272A' },
  ];
  return defs
    .map((d) => ({
      name: d.name,
      color: d.color,
      value: tasks.filter((t) => t.status === d.status).reduce((s, t) => s + t.vertexCount, 0),
    }))
    .filter((s) => s.value > 0);
}

/** Per-node completed vertices (real contribution), labelled by device. */
export function workloadByNode(tasks: TaskInfo[], nodes: NodeInfo[]): Array<{ nodeId: string; node: string; vertices: number; tasks: number }> {
  const byId = new Map<string, { vertices: number; tasks: number }>();
  for (const t of tasks) {
    if (t.status !== 'completed' || !t.nodeId) continue;
    const cur = byId.get(t.nodeId) ?? { vertices: 0, tasks: 0 };
    cur.vertices += t.vertexCount;
    cur.tasks += 1;
    byId.set(t.nodeId, cur);
  }
  return [...byId.entries()].map(([id, v]) => ({
    nodeId: id,
    node: nodes.find((n) => n.id === id)?.deviceLabel ?? `Node ${id.slice(0, 8)}…`,
    ...v,
  }));
}

const tooltipStyle = {
  background: '#FFFFFF',
  border: '1px solid #E4E4E7',
  borderRadius: 8,
  color: '#18181B',
  fontSize: 11,
  fontFamily: '"Spline Sans Mono", monospace',
} as const;

export function ThroughputChart({ tasks, bare = false }: { tasks: TaskInfo[]; bare?: boolean }) {
  const data = useMemo(() => throughputSeries(tasks), [tasks]);
  const peak = data.reduce((m, p) => Math.max(m, p.verticesPerSec), 0);
  const body =
    data.length === 0 ? (
      <EmptyState
        icon="memory"
        title="No throughput yet"
        body="Throughput appears here once tasks start completing in a live session."
      />
    ) : (
      <div className="h-56" role="img" aria-label={`Throughput chart, peak ${formatNumber(peak)} vertices per second`}>
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            <defs>
              <linearGradient id="qubro-throughput" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#18181B" stopOpacity={0.18} />
                <stop offset="100%" stopColor="#18181B" stopOpacity={0.02} />
              </linearGradient>
            </defs>
            <CartesianGrid stroke="#E4E4E7" vertical={false} />
            <XAxis dataKey="t" tick={{ fill: '#52525B', fontSize: 11, fontFamily: '"Spline Sans Mono", monospace' }} axisLine={false} tickLine={false} />
            <YAxis tick={{ fill: '#52525B', fontSize: 11, fontFamily: '"Spline Sans Mono", monospace' }} axisLine={false} tickLine={false} width={56} tickFormatter={(v: number) => formatNumber(v)} />
            <Tooltip contentStyle={tooltipStyle} formatter={(value, name) => [formatNumber(Number(value ?? 0)), name === 'verticesPerSec' ? 'vertices/sec' : 'cumulative vertices']} />
            <Area type="monotone" dataKey="verticesPerSec" stroke="#18181B" strokeWidth={2} fill="url(#qubro-throughput)" />
            <Area type="monotone" dataKey="cumulative" stroke="#A1A1AA" strokeWidth={1.5} strokeDasharray="4 4" fill="none" />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    );
  if (bare) return body;
  return (
    <Card>
      <CardHeader>
        <p className="eyebrow">Live throughput</p>
        <CardTitle>Throughput — vertices per second</CardTitle>
        <CardDescription>
          {data.length > 0
            ? <>Peak <span className="font-mono text-on-surface">{formatNumber(peak)}</span> vertices/sec · 5s buckets from completed tasks</>
            : 'Computed from completed tasks as results return.'}
        </CardDescription>
      </CardHeader>
      <CardContent>{body}</CardContent>
    </Card>
  );
}

export function WorkloadChart({ tasks, bare = false }: { tasks: TaskInfo[]; bare?: boolean }) {
  const data = useMemo(() => workloadDistribution(tasks), [tasks]);
  const total = data.reduce((s, d) => s + d.value, 0);
  const body =
    data.length === 0 ? (
      <EmptyState
        icon="analytics"
        title="No workload yet"
        body="Upload a GLB model and start a session — the vertex distribution will chart here from live task state."
      />
    ) : (
      <div className="flex flex-wrap items-center gap-gutter-lg">
        <div className="relative h-48 w-48 shrink-0" role="img" aria-label={`Workload donut, ${formatNumber(total)} vertices total`}>
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie data={data} dataKey="value" nameKey="name" innerRadius={58} outerRadius={84} paddingAngle={2} stroke="#FFFFFF" strokeWidth={2}>
                {data.map((d) => <Cell key={d.name} fill={d.color} />)}
              </Pie>
              <Tooltip contentStyle={tooltipStyle} formatter={(value) => [`${formatNumber(Number(value ?? 0))} vertices`, '']} />
            </PieChart>
          </ResponsiveContainer>
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
            <span className="font-mono text-mono-md tabular-nums">{formatNumber(total)}</span>
            <span className="eyebrow">vertices</span>
          </div>
        </div>
        <ul className="min-w-40 flex-1 space-y-gutter-sm font-body text-body-md">
          {data.map((d) => (
            <li key={d.name} className="flex items-center gap-gutter-sm">
              <span aria-hidden className="h-2.5 w-2.5 rounded-full border border-outline-variant" style={{ background: d.color }} />
              <span className="text-on-surface-variant">{d.name}</span>
              <span className="ml-auto font-mono text-mono-sm tabular-nums">{formatNumber(d.value)} · {total ? Math.round((d.value / total) * 100) : 0}%</span>
            </li>
          ))}
        </ul>
      </div>
    );
  if (bare) return body;
  return (
    <Card>
      <CardHeader>
        <p className="eyebrow">Workload distribution</p>
        <CardTitle>Vertices by task status</CardTitle>
        <CardDescription>
          {total > 0 ? <><span className="font-mono text-on-surface">{formatNumber(total)}</span> vertices across {formatNumber(tasks.length)} tasks</> : 'How the mesh is split across the task queue.'}
        </CardDescription>
      </CardHeader>
      <CardContent>{body}</CardContent>
    </Card>
  );
}
