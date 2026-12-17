import type { NodeInfo, TaskInfo } from '@qubro/shared';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { EmptyState } from '../common/AppShell';
import { Icon, deviceIcon } from '../common/Icon';
import { NodeStatusBadge, TaskStatusBadge } from '../common/Status';
import { useQubro } from '../../store/qubro';
import { cn, formatNumber, timeAgo } from '../../lib/utils';

/**
 * Node cards in the export language: white card, device glyph tile,
 * status pill, surface-container-low stat rows.
 * Every value is real node/task state.
 */
export function NodeList({ nodes, tasks = [], onDisconnect }: { nodes: NodeInfo[]; tasks?: TaskInfo[]; onDisconnect?: (node: NodeInfo) => void }) {
  if (nodes.length === 0) {
    return <EmptyState title="No nodes connected yet" body="Create a session and scan the QR code with a phone to add the first compute node." />;
  }
  return (
    <div className="grid gap-gutter-md md:grid-cols-2 lg:grid-cols-3">
      {nodes.map((n) => {
        const caps = n.capabilities;
        const assignedTasks = tasks.filter((t) => t.nodeId === n.id && (t.status === 'assigned' || t.status === 'processing'));
        const assigned = assignedTasks.length;
        const offline = n.status === 'offline';
        const processing = !offline && (n.status === 'busy' || assigned > 0);
        const info = n.deviceInfo;
        return (
          <article
            key={n.id}
            className="flex flex-col justify-between gap-gutter-md rounded-lg border border-outline-variant bg-surface-container p-gutter-md"
          >
            <div className="flex items-start justify-between gap-gutter-sm">
              <div className="flex min-w-0 items-center gap-gutter-sm">
                <span
                  className={cn(
                    'flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-outline-variant',
                    offline ? 'bg-surface-container-low text-status-idle' : 'bg-surface-container-low text-on-surface',
                  )}
                >
                  <Icon name={deviceIcon(n.deviceLabel)} className="text-[20px]" />
                </span>
                <div className="min-w-0">
                  <h2 className="truncate font-title text-title-sm text-on-surface">{n.deviceLabel}</h2>
                  <span className="block truncate font-mono text-mono-sm text-on-surface-variant">
                    {caps.hardwareConcurrency === null ? 'Cores unknown' : `${caps.hardwareConcurrency} cores`} · {caps.webWorker ? 'Web Worker' : 'No Web Worker'}
                  </span>
                  <span className="block truncate font-mono text-mono-sm text-on-surface-variant">
                    ID {n.id.slice(0, 8)}… · {info?.browser ?? 'Browser unknown'}{info?.browserVersion ? ` ${info.browserVersion}` : ''} · {info?.operatingSystem ?? 'OS unknown'}
                  </span>
                </div>
              </div>
              <NodeStatusBadge status={processing ? 'busy' : n.status} />
            </div>

            <div
              className={cn(
                'flex flex-col divide-y divide-outline-variant rounded-lg border border-outline-variant bg-surface-container-low px-3',
              )}
            >
              {(
                [
                  ['PROCESSING', processing ? 'Active' : offline ? 'Offline' : 'Idle'],
                  ['ASSIGNED WORKLOAD', assigned ? `${formatNumber(assigned)} task(s) · ${formatNumber(assignedTasks.reduce((sum, t) => sum + t.vertexCount, 0))} vertices` : 'None'],
                  ['COMPLETED TASKS', formatNumber(n.tasksCompleted)],
                  ['FAILED TASKS', formatNumber(n.tasksFailed)],
                  ['NETWORK', offline ? 'Disconnected' : info?.networkType ?? 'Connected · type not reported'],
                  ['DEVICE', info ? `${info.deviceType} · ${info.platform ?? 'platform unknown'}` : 'Not reported'], 
                ] as Array<[string, string]>
              ).map(([label, value]) => (
                <div key={label} className="flex justify-between gap-gutter-sm py-2">
                  <span className="font-label text-label-sm text-on-surface-variant">{label}</span>
                  <span className={cn('font-mono text-mono-sm tabular-nums', offline ? 'text-on-surface-variant' : 'text-on-surface')}>{value}</span>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap gap-gutter-xs">
              <Badge variant={caps.webWorker ? 'success' : 'danger'}>Web Worker{caps.webWorker ? '' : ' — not supported'}</Badge>
              <Badge variant={caps.webAssembly ? 'default' : 'muted'}>WASM{caps.webAssembly ? '' : ' — not detected'}</Badge>
              <Badge variant={caps.webGpu ? 'default' : 'muted'}>WebGPU{caps.webGpu ? ' detected · not used' : ' — not detected'}</Badge>
              {caps.batteryLevel !== null && (
                <Badge variant={caps.batteryLevel < 0.2 ? 'warning' : 'muted'}>
                  <Icon name={caps.batteryCharging ? 'battery_charging_full' : 'battery_full'} className="text-[14px]" />
                  <span className="font-mono tabular-nums">{Math.round(caps.batteryLevel * 100)}%</span>
                  {caps.batteryCharging ? ' charging' : ''}
                </Badge>
              )}
            </div>
            <p className="font-body text-body-sm text-on-surface-variant">
              Joined <span className="font-mono text-mono-sm">{timeAgo(n.joinedAt)}</span> · Last heartbeat{' '}
              <span className="font-mono text-mono-sm">{timeAgo(n.lastHeartbeat)}</span>
              {caps.deviceMemoryGb !== null ? <> · Memory <span className="font-mono text-mono-sm">~{caps.deviceMemoryGb} GB</span></> : <> · Memory not reported</>}
            </p>
            {onDisconnect && (
              <Button variant="destructive" size="sm" className="w-full" onClick={() => onDisconnect(n)}>
                <Icon name="link_off" className="text-[16px]" /> Disconnect device
              </Button>
            )}
          </article>
        );
      })}
    </div>
  );
}

/** Task queue table in the export language: mono IDs/ranges, status pills. */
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
            <span className="font-mono text-mono-sm tabular-nums text-on-surface-variant">× {counts[k]}</span>
          </span>
        ))}
        <span className="ml-auto font-mono text-mono-sm tabular-nums text-on-surface-variant">
          {Math.min(50, visible.length)} / {visible.length} shown
        </span>
      </div>
      {visible.length === 0 ? (
        <p className="font-body text-body-sm text-on-surface-variant">
          All {tasks.length} tasks are completed and hidden by the “Show completed tasks” setting.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-outline-variant bg-surface-container">
          <table className="w-full min-w-[640px] font-body text-body-md">
            <thead>
              <tr className="border-b border-outline-variant bg-surface-container-low text-left">
                {['Task ID', 'Operation', 'Vertex range', 'Assigned node', 'Status', 'Retries'].map((h) => (
                  <th key={h} className="eyebrow px-3 py-2.5">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visible.slice(0, 50).map((t) => (
                <tr key={t.id} className="border-b border-outline-variant transition-colors duration-state-change last:border-0 hover:bg-surface-container-low">
                  <td className="px-3 py-2.5 font-mono text-mono-sm">{t.id.slice(0, 12)}…</td>
                  <td className="px-3 py-2.5 font-mono text-mono-sm text-on-surface-variant">{t.operation}</td>
                  <td className="px-3 py-2.5 font-mono text-mono-sm tabular-nums">
                    {formatNumber(t.vertexOffset)} – {formatNumber(t.vertexOffset + t.vertexCount - 1)}
                  </td>
                  <td className="px-3 py-2.5 text-on-surface-variant">{nodeLabel(t.nodeId)}</td>
                  <td className="px-3 py-2.5"><TaskStatusBadge status={t.status} /></td>
                  <td className="px-3 py-2.5 font-mono text-mono-sm tabular-nums">{t.retryCount}{t.status === 'requeued' ? ' (requeuing)' : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {visible.length > 50 && <p className="mt-gutter-sm font-body text-body-sm text-on-surface-variant">Showing 50 of {visible.length} tasks.</p>}
    </div>
  );
}
