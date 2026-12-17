import type { ReactNode } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import { useQubro } from '../../store/qubro';
import { cn } from '../../lib/utils';
import { Icon, LogoTile } from './Icon';

export function SocketStatusPill() {
  const status = useQubro((s) => s.socketStatus);
  if (status === 'connected')
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-surface-container-low px-2.5 py-1 font-label text-label-sm text-on-surface">
        <span aria-hidden className="h-2 w-2 rounded-full bg-status-connected compute-pulse" /> Live
      </span>
    );
  if (status === 'connecting' || status === 'reconnecting')
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-dashed border-outline-variant bg-surface-container px-2.5 py-1 font-label text-label-sm text-on-surface-variant">
        <Icon name="progress_activity" className="animate-spin text-[14px]" /> Connecting…
      </span>
    );
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-surface-container-low px-2.5 py-1 font-label text-label-sm text-on-surface-variant">
      <span aria-hidden className="h-2 w-2 rounded-full bg-status-idle" /> Offline
    </span>
  );
}

/**
 * Export shell (design/ZIP-EXPORT-DESIGN.md): sticky top nav on surface,
 * logo tile + QUBRO, real route links, real session/socket status and a
 * settings icon. The export's dummy "Documentation" link and "AC" avatar
 * are removed — every element here navigates or reports live state.
 * Main column: max-w-7xl, px-16/24, py-24, gap-24 (export dashboard).
 */
export function AppShell() {
  const loc = useLocation();
  const session = useQubro((s) => s.session);
  const nodes = useQubro((s) => s.nodes);
  const online = nodes.filter((n) => n.status !== 'offline').length;
  const onSession = loc.pathname.startsWith('/dashboard/session/');

  const navLink = (to: string, label: string, active: boolean) => (
    <Link
      key={to + label}
      to={to}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'rounded px-2 py-1 font-label text-label-lg transition-colors duration-state-change',
        active ? 'text-on-surface' : 'text-on-surface-variant hover:text-on-surface',
      )}
    >
      {label}
    </Link>
  );

  return (
    <div className="min-h-screen bg-surface font-body text-on-surface">
      <header className="sticky top-0 z-40 border-b border-outline-variant bg-surface">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-gutter-md px-gutter-md lg:px-gutter-lg">
          <div className="flex items-center gap-gutter-md">
            <Link to="/" aria-label="QUBRO home" className="flex items-center gap-gutter-sm">
              <LogoTile />
              <span className="font-title text-title-sm tracking-wide text-on-surface">QUBRO</span>
            </Link>
            <nav className="hidden items-center gap-gutter-xs sm:flex" aria-label="Primary">
              {navLink('/dashboard', 'Dashboard', loc.pathname === '/dashboard')}
              {navLink('/dashboard/model', 'GLB Workspace', loc.pathname === '/dashboard/model')}
              {session &&
                navLink(`/dashboard/session/${session.id}?tab=pairing`, 'Session', onSession)}
            </nav>
          </div>
          <div className="flex items-center gap-gutter-sm">
            <span className="hidden items-center gap-1.5 font-label text-label-sm text-on-surface-variant md:inline-flex">
              <span
                aria-hidden
                className={cn('h-2 w-2 rounded-full', session ? 'bg-status-connected' : 'bg-status-idle')}
              />
              {session
                ? `Session ${session.code} · ${online} device${online === 1 ? '' : 's'}`
                : 'No active computing session'}
            </span>
            <SocketStatusPill />
            <Link
              to="/settings"
              title="Settings"
              aria-label="Settings"
              aria-current={loc.pathname === '/settings' ? 'page' : undefined}
              className={cn(
                'flex h-9 w-9 items-center justify-center rounded transition-colors duration-state-change hover:bg-surface-container-low',
                loc.pathname === '/settings' ? 'text-on-surface' : 'text-on-surface-variant hover:text-on-surface',
              )}
            >
              <Icon name="settings" className="text-[20px]" />
            </Link>
          </div>
        </div>
        {/* Mobile nav row (export top nav collapses; links stay reachable) */}
        <nav className="flex items-center gap-gutter-xs px-gutter-md pb-2 sm:hidden" aria-label="Primary mobile">
          {navLink('/dashboard', 'Dashboard', loc.pathname === '/dashboard')}
          {navLink('/dashboard/model', 'GLB Workspace', loc.pathname === '/dashboard/model')}
          {session && navLink(`/dashboard/session/${session.id}?tab=pairing`, 'Session', onSession)}
        </nav>
      </header>
      <main className="mx-auto flex w-full max-w-7xl flex-col gap-gutter-lg px-gutter-md py-gutter-lg lg:px-gutter-lg">
        <Outlet />
      </main>
    </div>
  );
}

/** Honest empty state in the export language: dashed outline-variant card, glyph, one action. */
export function EmptyState({
  title,
  body,
  icon = 'qr_code_2',
  action,
}: {
  title: string;
  body: string;
  icon?: string;
  action?: ReactNode;
}) {
  return (
    <div className="rounded-lg border border-dashed border-outline-variant bg-surface-container px-gutter-lg py-gutter-lg text-center">
      <span className="mx-auto mb-gutter-md flex h-11 w-11 items-center justify-center rounded-full bg-surface-container-low text-on-surface-variant">
        <Icon name={icon} className="text-[22px]" />
      </span>
      <p className="font-title text-title-sm text-on-surface">{title}</p>
      <p className="mx-auto mt-gutter-xs max-w-md font-body text-body-sm text-on-surface-variant">{body}</p>
      {action && <div className="mt-gutter-md flex flex-wrap justify-center gap-gutter-sm">{action}</div>}
    </div>
  );
}

export function StatCard({
  label,
  value,
  sub,
  icon,
  active = false,
}: {
  label: string;
  value: string;
  sub?: string;
  icon?: string;
  /** Kept for call-site compatibility; export metric cards are uniform white. */
  active?: boolean;
  tone?: string;
}) {
  void active;
  return (
    <div className="flex flex-col justify-between gap-gutter-sm rounded-lg border border-outline-variant bg-surface-container p-gutter-md">
      <div className="flex items-center justify-between gap-gutter-sm">
        <span className="font-label text-label-sm text-on-surface-variant">{label}</span>
        {icon && <Icon name={icon} className="text-[18px] text-on-surface-variant" />}
      </div>
      <span className="font-headline text-headline-lg tabular-nums text-on-surface">{value}</span>
      {sub && <span className="font-body text-body-sm text-on-surface-variant">{sub}</span>}
    </div>
  );
}

/** Section heading in the export language (headline-md + optional description). */
export function SectionPill({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span className={cn('inline-flex w-fit items-center gap-gutter-sm font-headline text-headline-md text-on-surface', className)}>
      {children}
    </span>
  );
}

/** Mono status pill (surface-container-low) used across the export screens. */
export function MonoPill({ children, active = false, className }: { children: ReactNode; active?: boolean; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-mono text-mono-sm tabular-nums',
        active
          ? 'bg-primary text-on-primary'
          : 'border border-outline-variant bg-surface-container-low text-on-surface-variant',
        className,
      )}
    >
      {children}
    </span>
  );
}
