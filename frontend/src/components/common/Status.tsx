import type { NodeStatus, SessionStatus, TaskStatus } from '@qubro/shared';
import { Badge } from '../ui/badge';
import { cn } from '../../lib/utils';

/**
 * Status system in the export zinc palette (status-connected /
 * status-processing / status-idle): dot + text label,
 * never colour alone. Live/processing states pulse (compute-pulse).
 */
export type StatusTone = 'ok' | 'assigned' | 'idle' | 'warn' | 'bad';

const TONE: Record<StatusTone, { dot: string; badge: 'success' | 'default' | 'muted' | 'warning' | 'danger' }> = {
  ok: { dot: 'bg-status-connected', badge: 'success' },
  assigned: { dot: 'bg-status-processing compute-pulse', badge: 'default' },
  idle: { dot: 'bg-status-idle', badge: 'muted' },
  warn: { dot: 'bg-outline', badge: 'warning' },
  bad: { dot: 'bg-error', badge: 'danger' },
};

export function StatusDot({ tone, className }: { tone: StatusTone; className?: string }) {
  return <span aria-hidden className={cn('inline-block h-2 w-2 shrink-0 rounded-full', TONE[tone].dot, className)} />;
}

export function StatusBadge({ tone, label, className }: { tone: StatusTone; label: string; className?: string }) {
  return (
    <Badge variant={TONE[tone].badge} className={className}>
      <span aria-hidden className={cn('h-2 w-2 shrink-0 rounded-full', tone === 'ok' ? 'bg-on-primary' : TONE[tone].dot, tone === 'assigned' && 'compute-pulse')} />
      {label}
    </Badge>
  );
}

const TASK: Record<TaskStatus, { tone: StatusTone; label: string }> = {
  pending: { tone: 'idle', label: 'Pending' },
  assigned: { tone: 'assigned', label: 'Assigned' },
  processing: { tone: 'assigned', label: 'Processing' },
  completed: { tone: 'ok', label: 'Completed' },
  failed: { tone: 'bad', label: 'Failed' },
  requeued: { tone: 'warn', label: 'Requeued' },
};

export function TaskStatusBadge({ status }: { status: TaskStatus }) {
  const s = TASK[status];
  return <StatusBadge tone={s.tone} label={s.label} />;
}

const NODE: Record<NodeStatus, { tone: StatusTone; label: string }> = {
  online: { tone: 'ok', label: 'CONNECTED' },
  busy: { tone: 'assigned', label: 'PROCESSING' },
  offline: { tone: 'bad', label: 'DISCONNECTED' },
};

export function NodeStatusBadge({ status }: { status: NodeStatus }) {
  const s = NODE[status];
  return <StatusBadge tone={s.tone} label={s.label} />;
}

const SESSION: Record<SessionStatus, { tone: StatusTone; label: string }> = {
  active: { tone: 'ok', label: 'ACTIVE' },
  ended: { tone: 'idle', label: 'ENDED' },
  expired: { tone: 'warn', label: 'EXPIRED' },
};

export function SessionStatusBadge({ status }: { status: SessionStatus }) {
  const s = SESSION[status];
  return <StatusBadge tone={s.tone} label={s.label} />;
}

/** Live/idle pill: mono-sm uppercase (export screens). */
export function LiveBadge({ live }: { live: boolean }) {
  return (
    <Badge variant={live ? 'success' : 'muted'} className="font-mono text-mono-sm uppercase">
      <span aria-hidden className={cn('h-2 w-2 shrink-0 rounded-full', live ? 'bg-on-primary compute-pulse' : 'bg-status-idle')} />
      {live ? 'Live' : 'Idle'}
    </Badge>
  );
}
