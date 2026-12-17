import { useState } from 'react';
import { RESOURCE_LIMITS } from '@qubro/shared';
import type { ResourceMode } from '@qubro/shared';
import { useQubro } from '../store/qubro';
import { api, ApiError } from '../services/api';
import { Button } from '../components/ui/button';
import { Alert, Label, Separator, Switch } from '../components/ui/primitives';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select-slider';
import { MonoPill, SectionPill } from '../components/common/AppShell';
import { Icon } from '../components/common/Icon';
import { cn, formatNumber } from '../lib/utils';

const MODES: Array<{ value: ResourceMode; label: string; desc: string }> = [
  { value: 'low', label: 'Low', desc: 'Gentlest on phones and battery.' },
  { value: 'balanced', label: 'Balanced', desc: 'The default for most sessions.' },
  { value: 'high', label: 'High', desc: 'Fastest, heaviest on devices.' },
];

/**
 * Settings (binding-08): header panel, Compute Engine + Network & Session
 * panels. The design's dummy toggles (WebGPU acceleration, adaptive chunk
 * sizing, auto-accept mesh peers, mesh-key reset, operator identity,
 * version tag) are replaced with controls that actually apply: resource
 * mode with real scheduler limits, show-completed-tasks, session revoke.
 * Remaining real constraints are listed below in the same panel language.
 */
export function SettingsPage() {
  const resourceMode = useQubro((s) => s.resourceMode);
  const setResourceMode = useQubro((s) => s.setResourceMode);
  const settings = useQubro((s) => s.settings);
  const setSettings = useQubro((s) => s.setSettings);
  const session = useQubro((s) => s.session);
  const hostToken = useQubro((s) => s.hostToken);
  const activity = useQubro((s) => s.activity);
  const clearActivity = useQubro((s) => s.clearActivity);
  const setSession = useQubro((s) => s.setSession);
  const addActivity = useQubro((s) => s.addActivity);
  const socketStatus = useQubro((s) => s.socketStatus);
  const [error, setError] = useState<string | null>(null);
  const limits = RESOURCE_LIMITS[resourceMode];

  async function revokeCurrent() {
    if (!session || !hostToken) return;
    if (!window.confirm(`Revoke session ${session.code}? All nodes will be disconnected and the join link will stop working.`)) return;
    try {
      await api.revokeSession(session.id, hostToken);
      addActivity('session:ended', `Session ${session.code} revoked from settings`);
      setSession(null, null);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : (e as Error).message);
    }
  }

  const factRows = (rows: Array<[string, string]>) => (
    <div className="flex flex-col gap-gutter-sm">
      {rows.map(([k, v]) => (
        <div key={k} className="flex flex-wrap items-center justify-between gap-gutter-sm rounded-md border-2 border-secondary-border bg-secondary-panel p-gutter-md">
          <span className="font-label text-label-sm uppercase text-secondary-text">{k}</span>
          <span className="font-mono text-mono-sm text-primary-text">{v}</span>
        </div>
      ))}
    </div>
  );

  return (
    <div className="flex flex-col gap-gutter-md">
      {error && <Alert tone="danger">{error}</Alert>}

      {/* Header */}
      <header className="flex flex-wrap items-center justify-between gap-gutter-md rounded-lg border-4 border-primary-border bg-primary-panel p-gutter-xl">
        <div className="flex items-center gap-gutter-md">
          <div className="flex h-14 w-14 items-center justify-center rounded-full border-2 border-primary-border bg-active-element text-on-active-element">
            <Icon name="settings" className="text-[28px]" />
          </div>
          <div>
            <h1 className="font-headline text-headline-lg text-primary-text">System Settings</h1>
            <p className="font-mono text-mono-sm text-secondary-text">
              {session ? `Session: ${session.code}` : 'No active session'} · Connection: {socketStatus}
            </p>
          </div>
        </div>
        <MonoPill>{resourceMode} mode</MonoPill>
      </header>

      <section className="grid flex-1 grid-cols-1 gap-gutter-md lg:grid-cols-2">
        {/* Compute engine */}
        <div className="flex flex-col gap-gutter-md rounded-lg border-4 border-primary-border bg-primary-panel p-gutter-xl">
          <SectionPill>Compute Engine</SectionPill>

          <div>
            <p className="font-title text-title-sm text-primary-text">Resource mode</p>
            <p className="font-body text-body-sm text-secondary-text">
              Concurrency and vertex budget enforced per connected browser node. Applies to new sessions; a live session keeps the mode it was created with.
            </p>
            <div className="mt-gutter-md grid gap-gutter-sm sm:grid-cols-3" role="radiogroup" aria-label="Resource mode">
              {MODES.map((m) => {
                const l = RESOURCE_LIMITS[m.value];
                const selected = resourceMode === m.value;
                return (
                  <button
                    key={m.value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => setResourceMode(m.value)}
                    className={cn(
                      'rounded-md border-2 p-gutter-md text-left transition-colors duration-state-change',
                      selected
                        ? 'border-primary-border bg-active-element text-on-active-element'
                        : 'border-secondary-border bg-secondary-panel text-primary-text hover:bg-panel-highlight',
                    )}
                  >
                    <span className="flex items-center justify-between">
                      <span className="font-title text-title-sm">{m.label}</span>
                      {selected && <Icon name="check_circle" className="text-[18px]" />}
                    </span>
                    <span className={cn('mt-gutter-sm block font-mono text-mono-sm tabular-nums', !selected && 'text-secondary-text')}>
                      {l.maxConcurrentTasksPerNode} task{l.maxConcurrentTasksPerNode === 1 ? '' : 's'} per node · {formatNumber(l.maxVerticesInFlightPerNode)} vertices in flight
                    </span>
                    <span className={cn('mt-gutter-xs block font-body text-body-sm', selected ? 'opacity-80' : 'text-secondary-text')}>{m.desc}</span>
                  </button>
                );
              })}
            </div>
            <div className="mt-gutter-md max-w-xs">
              <Label>Mode</Label>
              <Select value={resourceMode} onValueChange={(v) => setResourceMode(v as ResourceMode)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {MODES.map((m) => (
                    <SelectItem key={m.value} value={m.value}>{m.label === 'High' ? 'High performance' : m.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {factRows([
            ['Max concurrent tasks / node', String(limits.maxConcurrentTasksPerNode)],
            ['Max vertices in flight / node', formatNumber(limits.maxVerticesInFlightPerNode)],
            ['Batch size (vertices per task)', formatNumber(limits.maxVerticesInFlightPerNode)],
          ])}

          <div className="flex items-center justify-between gap-gutter-lg">
            <div>
              <p className="font-title text-title-sm text-primary-text">Show completed tasks</p>
              <p className="font-body text-body-sm text-secondary-text">Include completed tasks in the session task table.</p>
            </div>
            <Switch
              checked={settings.showCompletedTasks}
              onCheckedChange={(v) => setSettings({ showCompletedTasks: v })}
              aria-label="Show completed tasks"
            />
          </div>
          <p className="font-body text-body-sm text-secondary-text">
            Failed tasks requeue automatically (max 3 retries) — enforced by the backend scheduler, so there is no toggle for it here.
          </p>
        </div>

        {/* Network & session */}
        <div className="flex flex-col justify-between gap-gutter-md rounded-lg border-4 border-primary-border bg-primary-panel p-gutter-xl">
          <div className="flex flex-col gap-gutter-md">
            <SectionPill>Network &amp; Session</SectionPill>
            {factRows([
              ['Heartbeat interval', '15s'],
              ['WebSocket status', socketStatus],
              ['Default session TTL', '2 hours'],
              ['Current session', session ? `${session.code} · expires ${new Date(session.expiresAt).toLocaleString()}` : 'None in this browser'],
              ['Duplicate registration', 'One per device fingerprint + token'],
            ])}
            <p className="flex items-start gap-gutter-sm font-body text-body-sm text-secondary-text">
              <Icon name="shield" className="mt-0.5 shrink-0 text-[16px]" />
              <span>
                Join tokens are random, single-session, revocable and hashed before storage. Nodes run only the whitelisted{' '}
                <code className="font-mono text-mono-sm">vertex-transform</code> operation in a Web Worker — no arbitrary code — and every result is
                checksum-verified before reassembly.
              </span>
            </p>
          </div>

          <div className="flex flex-col gap-gutter-sm">
            <div className="flex items-center justify-between gap-gutter-md rounded-md border-2 border-inactive-element bg-secondary-panel p-gutter-md">
              <div>
                <p className="font-title text-title-sm text-primary-text">Revoke Current Session</p>
                <p className="font-body text-body-sm text-secondary-text">
                  {session ? `Disconnects all browser nodes in ${session.code} immediately` : 'No active session in this browser to revoke'}
                </p>
              </div>
              <Button variant="destructive" className="shrink-0" onClick={() => void revokeCurrent()} disabled={!session || !hostToken}>
                Revoke
              </Button>
            </div>
            <div className="flex items-center justify-between gap-gutter-md rounded-md border-2 border-inactive-element bg-secondary-panel p-gutter-md">
              <div>
                <p className="font-title text-title-sm text-primary-text">Clear Activity History</p>
                <p className="font-body text-body-sm text-secondary-text">
                  Purges the {activity.length} event{activity.length === 1 ? '' : 's'} in this browser&apos;s activity log. Server state is untouched.
                </p>
              </div>
              <Button variant="destructive" className="shrink-0" onClick={clearActivity} disabled={activity.length === 0}>
                Clear
              </Button>
            </div>
          </div>
        </div>
      </section>

      {/* Upload constraints, same panel language */}
      <section aria-label="Upload constraints" className="rounded-lg border-4 border-primary-border bg-primary-panel p-gutter-xl">
        <SectionPill>Uploads</SectionPill>
        <div className="mt-gutter-md">
          {factRows([
            ['Max GLB size', '50 MB'],
            ['Allowed types', '.glb only'],
            ['Validation', 'Binary glTF magic bytes + parseable geometry, checked locally'],
            ['Offline threshold', 'Missed heartbeats mark the node offline and requeue its tasks'],
          ])}
        </div>
        <Separator className="my-gutter-lg" />
        <p className="font-body text-body-sm text-secondary-text">
          Changes apply immediately in this browser. There is no server-side settings endpoint, so nothing here pretends to save remotely.
        </p>
      </section>
    </div>
  );
}
