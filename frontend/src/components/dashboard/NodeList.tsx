import type { NodeInfo, TaskInfo } from '@qubro/shared';
import { Badge } from '../ui/badge';
import { EmptyState } from '../common/AppShell';
import { Icon, deviceIcon } from '../common/Icon';
import { NodeStatusBadge, TaskStatusBadge } from '../common/Status';
import { useQubro } from '../../store/qubro';
import { cn, formatNumber, timeAgo } from '../../lib/utils';

/**
 * Node cards per binding-05: primary panel, device glyph in an active
 * circle, CONNECTED/DISCONNECTED pill, secondary-panel stat rows.
 * Every value is real node/task state.
 */
export function NodeList({ nodes, tasks = [] }: { nodes: NodeInfo[]; tasks?: TaskInfo[] }) {
  if (nodes.length === 0) {
    return <EmptyState title="No nodes connected yet" body="Create a session and scan the QR code with a phone to add the first compute node." />;
  }
  return (
    <div className="grid gap-gutter-md md:grid-cols-2 lg:grid-cols-3">
      {nodes.map((n) => {
        const caps = n.capabilities;
        const assigned = tasks.filter((t) => t.nodeId === n.id).length;
        const offline = n.status === 'offline';
        return (
          <article
            key={n.id}
            className="flex flex-col justify-between gap-gutter-md rounded-lg border-4 border-primary-border bg-primary-panel p-gutter-lg"
          >
            <div className="flex items-start justify-between gap-gutter-sm">
              <div className="flex min-w-0 items-center gap-gutter-sm">
                <span
                  className={cn(
                    'flex h-10 w-10 shrink-0 items-center justify-center rounded-full',
                    offline ? 'bg-inactive-element text-on-inactive-element' : 'bg-active-element text-on-active-element',
                  )}
                >
                  <Icon name={deviceIcon(n.deviceLabel)} className="text-[20px]" />
                </span>
                <div className="min-w-0">
                  <h2 className="truncate font-title text-title-md text-primary-text">{n.deviceLabel}</h2>
                  <span className="font-mono text-mono-sm text-secondary-text">
                    {caps.hardwareConcurrency} cores · {caps.webWorker ? 'Web Worker' : 'No Web Worker'}
                  </span>
                </div>
              </div>
              <NodeStatusBadge status={n.status} />
            </div>

            <div
              className={cn(
                'flex flex-col gap-gutter-xs rounded-md border-2 bg-secondary-panel p-gutter-md',
                offline ? 'border-inactive-element' : 'border-secondary-border',
              )}
            >
              {(
                [
                  ['PROCESSING', n.status === 'busy' ? 'Active' : offline ? 'Offline' : 'Idle'],
                  ['ASSIGNED TASKS', formatNumber(assigned)],
                  ['COMPLETED TASKS', formatNumber(n.tasksCompleted)],
                  ['FAILED TASKS', formatNumber(n.tasksFailed)],
                ] as Array<[string, string]>
              ).map(([label, value]) => (
                <div key={label} className="flex justify-between gap-gutter-sm">
                  <span className="font-label text-label-sm text-secondary-text">{label}</span>
                  <span className={cn('font-mono text-mono-sm tabular-nums', offline ? 'text-secondary-text' : 'text-primary-text')}>{value}</span>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap gap-gutter-xs">
              <Badge variant={caps.webWorker ? 'success' : 'danger'}>Web Worker{caps.webWorker ? '' : ' — not supported'}</Badge>
              <Badge variant={caps.webAssembly ? 'default' : 'muted'}>WASM{caps.webAssembly ? '' : ' — not detected'}</Badge>
              <Badge variant={caps.webGpu ? 'default' : 'muted'}>WebGPU{caps.webGpu ? ' detected' : ' — not detected'}</Badge>
              {caps.batteryLevel !== null && (
                <Badge variant={caps.batteryLevel < 0.2 ? 'warning' : 'muted'}>
                  <Icon name={caps.batteryCharging ? 'battery_charging_full' : 'battery_full'} className="text-[14px]" />
                  <span className="font-mono tabular-nums">{Math.round(caps.batteryLevel * 100)}%</span>
                  {caps.batteryCharging ? ' charging' : ''}
                </Badge>
              )}
            </div>
            <p className="font-body text-body-sm text-secondary-text">
              Joined <span className="font-mono text-mono-sm">{timeAgo(n.joinedAt)}</span> · Last heartbeat{' '}
              <span className="font-mono text-mono-sm">{timeAgo(n.lastHeartbeat)}</span>
            </p>
          </article>
        );
      })}
    </div>
  );
}

/** Task queue table in the binding language: mono IDs/ranges, status pills. */
export function TaskTable({ tasks, nodes = [] }: { tasks: TaskInfo[]; nodes?: NodeInfo[] }) {
  const showCompleted = useQubro((s) => s.settings.showCompletedTasks);
  if (tasks.length === 0) {
    return (
      <EmptyState
        icon="hourglass_empty"
        title="No tasks yet — start processing to generate the task queue"
        body="Tasks appear here once a session starts distributing vertex-transformation batches to connected nodes."
      />
    );
  }
  const visible = showCompleted ? tasks : tasks.filter((t) => t.status !== 'completed');
  const counts = tasks.reduce<Record<string, number>>((acc, t) => {
    acc[t.status] = (acc[t.status] ?? 0) + 1;
    return acc;
  }, {});
  const nodeLabel = (id: string | null) =>
    id ? (nodes.find((n) => n.id === id)?.deviceLabel ?? `Node ${id.slice(0, 8)}…`) : '—';
  return (
    <div>
      <div className="mb-gutter-md flex flex-wrap items-center gap-gutter-sm">
        {(Object.keys(counts) as TaskInfo['status'][]).map((k) => (
          <span key={k} className="inline-flex items-center gap-gutter-xs">
            <TaskStatusBadge status={k} />
            <span className="font-mono text-mono-sm tabular-nums text-secondary-text">× {counts[k]}</span>
          </span>
        ))}
        <span className="ml-auto font-mono text-mono-sm tabular-nums text-secondary-text">
          {Math.min(50, visible.length)} / {visible.length} shown
        </span>
      </div>
      {visible.length === 0 ? (
        <p className="font-body text-body-sm text-secondary-text">
          All {tasks.length} tasks are completed and hidden by the “Show completed tasks” setting.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-md border-2 border-secondary-border bg-secondary-panel">
          <table className="w-full min-w-[640px] font-body text-body-md">
            <thead>
              <tr className="border-b-2 border-secondary-border text-left">
                {['Task ID', 'Operation', 'Vertex range', 'Assigned node', 'Status', 'Retries'].map((h) => (
                  <th key={h} className="eyebrow px-gutter-lg py-gutter-md">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visible.slice(0, 50).map((t) => (
                <tr key={t.id} className="border-b border-panel-highlight transition-colors duration-state-change last:border-0 hover:bg-panel-highlight">
                  <td className="px-gutter-lg py-gutter-md font-mono text-mono-sm">{t.id.slice(0, 12)}…</td>
                  <td className="px-gutter-lg py-gutter-md font-mono text-mono-sm text-secondary-text">{t.operation}</td>
                  <td className="px-gutter-lg py-gutter-md font-mono text-mono-sm tabular-nums">
                    {formatNumber(t.vertexOffset)} – {formatNumber(t.vertexOffset + t.vertexCount - 1)}
                  </td>
                  <td className="px-gutter-lg py-gutter-md text-secondary-text">{nodeLabel(t.nodeId)}</td>
                  <td className="px-gutter-lg py-gutter-md"><TaskStatusBadge status={t.status} /></td>
                  <td className="px-gutter-lg py-gutter-md font-mono text-mono-sm tabular-nums">{t.retryCount}{t.status === 'requeued' ? ' (requeuing)' : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {visible.length > 50 && <p className="mt-gutter-sm font-body text-body-sm text-secondary-text">Showing 50 of {visible.length} tasks.</p>}
    </div>
  );
}
