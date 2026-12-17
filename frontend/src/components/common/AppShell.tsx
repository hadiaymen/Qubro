import type { ReactNode } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import { useQubro } from '../../store/qubro';
import { cn } from '../../lib/utils';
import { Icon, QubroMark } from './Icon';

export function SocketStatusPill() {
  const status = useQubro((s) => s.socketStatus);
  if (status === 'connected')
    return (
      <span className="inline-flex items-center gap-gutter-sm rounded-full bg-active-element px-gutter-md py-gutter-xs font-mono text-mono-sm uppercase text-on-active-element">
        <span aria-hidden className="h-2 w-2 rounded-full bg-main-bg compute-pulse" /> Live
      </span>
    );
  if (status === 'connecting' || status === 'reconnecting')
    return (
      <span className="inline-flex items-center gap-gutter-sm rounded-full border-2 border-dashed border-secondary-border bg-secondary-panel px-gutter-md py-gutter-xs font-mono text-mono-sm uppercase text-primary-text">
        <Icon name="progress_activity" className="animate-spin text-[14px]" /> Connecting…
      </span>
    );
  return (
    <span className="inline-flex items-center gap-gutter-sm rounded-full bg-inactive-element px-gutter-md py-gutter-xs font-mono text-mono-sm uppercase text-on-inactive-element">
      <Icon name="wifi_off" className="text-[14px]" /> Offline
    </span>
  );
}

interface NavItem {
  key: string;
  title: string;
  icon: string;
  to: string;
  active: boolean;
}

/**
 * Binding shell (screens 01/03–08): page padding, 1240px outer frame
 * (4px primary border, 24px radius), inner frame (2px secondary border,
 * 20px radius), 72px icon sidebar. Landing (02) uses the same frames
 * with wider inner padding and no sidebar. Sidebar glyphs and order are
 * the binding screens': dashboard, memory, devices, view_in_ar,
 * qr_code_2, analytics, then settings. Session views are reached via
 * ?tab= so each glyph lands on its binding screen.
 */
export function AppShell() {
  const loc = useLocation();
  const session = useQubro((s) => s.session);
  const socketStatus = useQubro((s) => s.socketStatus);
  const isLanding = loc.pathname === '/';
  const tab = new URLSearchParams(loc.search).get('tab');
  const sessionPath = session ? `/dashboard/session/${session.id}` : '/dashboard';
  const onSession = loc.pathname.startsWith('/dashboard/session/');

  const nav: NavItem[] = [
    { key: 'dashboard', title: 'Dashboard', icon: 'dashboard', to: '/dashboard', active: loc.pathname === '/dashboard' },
    { key: 'live', title: 'Compute Monitor', icon: 'memory', to: `${sessionPath}?tab=live`, active: onSession && tab === 'live' },
    { key: 'nodes', title: 'Connected Nodes', icon: 'devices', to: `${sessionPath}?tab=nodes`, active: onSession && tab === 'nodes' },
    { key: 'model', title: 'GLB Models', icon: 'view_in_ar', to: '/dashboard/model', active: loc.pathname === '/dashboard/model' },
    { key: 'pairing', title: 'Sessions & Pairing', icon: 'qr_code_2', to: `${sessionPath}?tab=pairing`, active: onSession && (tab === 'pairing' || tab === null) },
    { key: 'results', title: 'Results', icon: 'analytics', to: `${sessionPath}?tab=results`, active: onSession && tab === 'results' },
  ];
  const settingsActive = loc.pathname === '/settings';

  const navButton = (item: NavItem) => (
    <Link
      key={item.key}
      to={item.to}
      title={item.title}
      aria-label={item.title}
      aria-current={item.active ? 'page' : undefined}
      className={cn(
        'flex h-11 w-11 items-center justify-center rounded-[12px] border-2 transition-colors duration-state-change',
        item.active
          ? 'border-primary-border bg-active-element text-on-active-element'
          : 'border-secondary-border bg-secondary-panel text-on-secondary-panel hover:bg-panel-highlight',
      )}
    >
      <Icon name={item.icon} className="text-[20px]" />
    </Link>
  );

  return (
    <div className="flex min-h-screen items-stretch justify-center bg-main-bg p-gutter-md font-body text-primary-text sm:p-gutter-lg">
      <div className="flex w-full max-w-[1240px] rounded-xl border-4 border-primary-border bg-main-bg p-gutter-xs lg:min-h-[780px]">
        <div
          className={cn(
            'flex w-full flex-col gap-gutter-md rounded-lg border-2 border-secondary-border bg-main-bg',
            isLanding ? 'justify-between gap-gutter-xl p-gutter-md sm:p-gutter-xl' : 'p-gutter-md lg:flex-row',
          )}
        >
          {!isLanding && (
            <aside
              aria-label="Primary Navigation"
              className="flex w-full shrink-0 flex-wrap items-center justify-between gap-gutter-md rounded-lg border-4 border-primary-border bg-primary-panel px-gutter-sm py-gutter-md lg:w-[72px] lg:flex-col lg:flex-nowrap"
            >
              <div className="flex items-center gap-gutter-md lg:flex-col">
                <Link
                  to="/"
                  title="QUBRO Home"
                  aria-label="QUBRO home"
                  className="flex h-11 w-11 items-center justify-center rounded-full border-2 border-primary-border bg-secondary-panel p-1.5 transition-colors duration-state-change hover:bg-panel-highlight"
                >
                  <QubroMark className="h-full w-full" />
                </Link>
                <div aria-hidden className="hidden h-0.5 w-7 bg-secondary-border lg:block" />
                <nav className="flex items-center gap-gutter-sm lg:flex-col" aria-label="Primary">
                  {nav.map(navButton)}
                </nav>
              </div>
              <div className="flex items-center gap-gutter-sm lg:flex-col">
                <div aria-hidden className="mb-gutter-xs hidden h-0.5 w-7 bg-secondary-border lg:block" />
                {navButton({ key: 'settings', title: 'Settings', icon: 'settings', to: '/settings', active: settingsActive })}
                {/* Real socket state in the design's avatar slot (no dummy operator). */}
                <div
                  title={socketStatus === 'connected' ? 'Live connection to backend' : `Backend connection: ${socketStatus}`}
                  aria-label={`Backend connection: ${socketStatus}`}
                  className={cn(
                    'flex h-11 w-11 items-center justify-center rounded-full border-2 border-primary-border',
                    socketStatus === 'connected' ? 'bg-active-element text-on-active-element' : 'bg-inactive-element text-on-inactive-element',
                  )}
                >
                  <Icon name={socketStatus === 'connected' ? 'sensors' : 'sensors_off'} className="text-[20px]" />
                </div>
              </div>
            </aside>
          )}
          <main className={cn('min-w-0 flex-1', isLanding && 'flex flex-col justify-between gap-gutter-xl')}>
            <Outlet />
          </main>
        </div>
      </div>
    </div>
  );
}

/** Honest empty state in the binding language: dashed secondary panel, glyph, one action. */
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
    <div className="rounded-lg border-2 border-dashed border-secondary-border bg-secondary-panel px-gutter-xl py-gutter-xl text-center">
      <span className="mx-auto mb-gutter-md flex h-11 w-11 items-center justify-center rounded-full border-2 border-primary-border bg-primary-panel">
        <Icon name={icon} className="text-[22px]" />
      </span>
      <p className="font-title text-title-md text-primary-text">{title}</p>
      <p className="mx-auto mt-gutter-xs max-w-md font-body text-body-sm text-secondary-text">{body}</p>
      {action && <div className="mt-gutter-lg flex flex-wrap justify-center gap-gutter-sm">{action}</div>}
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
  /** Binding live screen: the last stat panel is active-element filled. */
  active?: boolean;
  tone?: string;
}) {
  return (
    <div
      className={cn(
        'flex flex-col gap-gutter-xs rounded-lg border-4 p-gutter-lg',
        active ? 'border-primary-border bg-active-element text-on-active-element' : 'border-primary-border bg-primary-panel',
      )}
    >
      <div className="flex items-center justify-between gap-gutter-sm">
        <span className={cn('font-label text-label-sm uppercase', !active && 'text-secondary-text')}>{label}</span>
        {icon && <Icon name={icon} className="text-[18px]" />}
      </div>
      <span className="font-headline text-headline-lg tabular-nums">{value}</span>
      {sub && <span className={cn('font-body text-body-sm', !active && 'text-secondary-text')}>{sub}</span>}
    </div>
  );
}

/** Active-element section pill used across the binding screens. */
export function SectionPill({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span className={cn('inline-flex w-fit items-center gap-gutter-sm rounded-full bg-active-element px-gutter-md py-gutter-xs font-label text-label-lg uppercase text-on-active-element', className)}>
      {children}
    </span>
  );
}

/** Mono status pill (secondary panel) used across the binding screens. */
export function MonoPill({ children, active = false, className }: { children: ReactNode; active?: boolean; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-gutter-sm rounded-full px-gutter-md py-gutter-xs font-mono text-mono-sm uppercase tabular-nums',
        active ? 'bg-active-element text-on-active-element' : 'border-2 border-secondary-border bg-secondary-panel text-primary-text',
        className,
      )}
    >
      {children}
    </span>
  );
}
