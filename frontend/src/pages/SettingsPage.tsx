import { useState } from 'react';
import { RESOURCE_LIMITS } from '@qubro/shared';
import type { ResourceMode } from '@qubro/shared';
import { useQubro } from '../store/qubro';
import { api, ApiError } from '../services/api';
import { Button } from '../components/ui/button';
import { Alert, Label, Separator, Switch } from '../components/ui/primitives';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select-slider';
import { MonoPill, SectionPill } from '../components/common/AppShell';
import { WorkflowConfigControls } from '../components/workflow/WorkflowChrome';
import { Icon } from '../components/common/Icon';
import { cn, formatNumber } from '../lib/utils';

const MODES: Array<{ value: ResourceMode; label: string; desc: string }> = [
  { value: 'low', label: 'Low', desc: 'Gentlest on phones and battery.' },
  { value: 'balanced', label: 'Balanced', desc: 'The default for most sessions.' },
  { value: 'high', label: 'Performance', desc: 'Fastest, heaviest on devices.' },
];

/**
 * Settings in the export language: header, Compute Engine + Network &
 * Session cards. Only controls that actually apply are shown: resource
 * mode with real scheduler limits, show-completed-tasks, session revoke.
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
  const workflowSettings = useQubro((s) => s.workflowSettings);
  const setWorkflowSettings = useQubro((s) => s.setWorkflowSettings);
  const tasks = useQubro((s) => s.tasks);
  const [applyingWorkflow, setApplyingWorkflow] = useState(false);
  const [workflowMessage, setWorkflowMessage] = useState<string | null>(null);
  const [modeMessage, setModeMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const limits = RESOURCE_LIMITS[resourceMode];

  /**
   * Resource mode: stored as the default for new sessions and, when this
   * browser hosts a live session, applied to it immediately (the backend
   * scheduler reads the mode at dispatch, so new caps govern new task
   * assignments without disturbing in-flight tasks).
   */
  async function changeResourceMode(mode: ResourceMode) {
    setResourceMode(mode);
    setModeMessage(null);
    if (!session || !hostToken || session.resourceMode === mode) return;
    try {
      const updated = await api.updateWorkflowConfig(session.id, { resourceMode: mode }, hostToken);
      setSession(updated, undefined, undefined, useQubro.getState().joinUrl);
      addActivity('session:workflow-updated', `Resource mode applied to live session ${updated.code}: ${mode}`);
      setModeMessage(`Applied to live session ${updated.code} for new task assignments.`);
    } catch (e) {
      setError(
        `Mode saved for new sessions, but applying it to the live session failed: ${
          e instanceof ApiError ? e.message : (e as Error).message
        }`,
      );
    }
  }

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

  async function applyWorkflowToSession() {
    if (!session || !hostToken || tasks.length > 0) return;
    setApplyingWorkflow(true);
    setWorkflowMessage(null);
    try {
      const updated = await api.updateWorkflowConfig(session.id, workflowSettings, hostToken);
      setSession(updated, undefined, undefined, useQubro.getState().joinUrl);
      addActivity(
        'session:workflow-updated',
        `Workflow updated from settings: ${updated.minimumNodes} node minimum, ${updated.preparationSeconds}s preparation target`,
      );
      setWorkflowMessage(`Applied to session ${updated.code}.`);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : (e as Error).message);
    } finally {
      setApplyingWorkflow(false);
    }
  }

  const factRows = (rows: Array<[string, string]>) => (
    <div className="flex flex-col gap-gutter-sm">
      {rows.map(([k, v]) => (
        <div key={k} className="flex flex-wrap items-center justify-between gap-gutter-sm rounded-lg border border-outline-variant bg-surface-container-low px-3 py-2.5">
          <span className="font-label text-label-sm uppercase text-on-surface-variant">{k}</span>
          <span className="font-mono text-mono-sm text-on-surface">{v}</span>
        </div>
      ))}
    </div>
  );

  return (
    <div className="flex flex-col gap-gutter-lg">
      {error && <Alert tone="danger">{error}</Alert>}

      {/* Header */}
      <header className="flex flex-wrap items-end justify-between gap-gutter-md">
        <div className="flex items-center gap-gutter-md">
          <div className="flex h-11 w-11 items-center justify-center rounded-lg border border-outline-variant bg-surface-container-low text-on-surface">
            <Icon name="settings" className="text-[22px]" />
          </div>
          <div>
            <h1 className="font-display text-display-lg-mobile text-on-surface">System Settings</h1>
            <p className="font-mono text-mono-sm text-on-surface-variant">
              {session ? `Session: ${session.code}` : 'No active session'} · Connection: {socketStatus}
            </p>
          </div>
        </div>
        <MonoPill>{resourceMode} mode</MonoPill>
      </header>

      <section className="grid flex-1 grid-cols-1 gap-gutter-lg lg:grid-cols-2">
        {/* Compute engine */}
        <div className="flex flex-col gap-gutter-md rounded-lg border border-outline-variant bg-surface-container p-gutter-lg">
          <SectionPill>Compute Engine</SectionPill>

          <div>
            <p className="font-title text-title-sm text-on-surface">Resource mode</p>
            <p className="font-body text-body-sm text-on-surface-variant">
              Concurrency and vertex budget enforced per connected browser node. Applies to new sessions
              {session && hostToken
                ? ` and, when changed here, to live session ${session.code} for new task assignments.`
                : '; with a live hosted session, changing it here also updates that session.'}
            </p>
            {modeMessage && (
              <p className="mt-gutter-xs font-body text-body-sm text-on-surface-variant" role="status">{modeMessage}</p>
            )}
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
                    onClick={() => void changeResourceMode(m.value)}
                    className={cn(
                      'rounded-lg border p-gutter-md text-left transition-colors duration-state-change',
                      selected
                        ? 'border-primary bg-surface-container-low text-on-surface'
                        : 'border-outline-variant bg-surface-container text-on-surface hover:bg-surface-container-low',
                    )}
                  >
                    <span className="flex items-center justify-between">
                      <span className="font-title text-title-sm">{m.label}</span>
                      {selected && <Icon name="check_circle" className="text-[18px]" />}
                    </span>
                    <span className={cn('mt-gutter-sm block font-mono text-mono-sm tabular-nums', !selected && 'text-on-surface-variant')}>
                      {l.maxConcurrentTasksPerNode} task{l.maxConcurrentTasksPerNode === 1 ? '' : 's'} per node · {formatNumber(l.maxVerticesInFlightPerNode)} vertices in flight
                    </span>
                    <span className={cn('mt-gutter-xs block font-body text-body-sm', selected ? 'opacity-80' : 'text-on-surface-variant')}>{m.desc}</span>
                  </button>
                );
              })}
            </div>
            <div className="mt-gutter-md max-w-xs">
              <Label>Mode</Label>
              <Select value={resourceMode} onValueChange={(v) => void changeResourceMode(v as ResourceMode)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {MODES.map((m) => (
                    <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>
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
              <p className="font-title text-title-sm text-on-surface">Show completed tasks</p>
              <p className="font-body text-body-sm text-on-surface-variant">Include completed tasks in the session task table.</p>
            </div>
            <Switch
              checked={settings.showCompletedTasks}
              onCheckedChange={(v) => setSettings({ showCompletedTasks: v })}
              aria-label="Show completed tasks"
            />
          </div>
          <p className="font-body text-body-sm text-on-surface-variant">
            Failed tasks requeue automatically (max 3 retries) — enforced by the backend scheduler, so there is no toggle for it here.
          </p>
        </div>

        {/* Network & session */}
        <div className="flex flex-col justify-between gap-gutter-md rounded-lg border border-outline-variant bg-surface-container p-gutter-lg">
          <div className="flex flex-col gap-gutter-lg">
            <SectionPill>Network &amp; Session</SectionPill>
            {factRows([
              ['Heartbeat interval', '15s'],
              ['WebSocket status', socketStatus],
              ['Default session TTL', '2 hours'],
              ['Current session', session ? `${session.code} · ${session.minimumNodes} node minimum · ${session.preparationSeconds}s preparation · expires ${new Date(session.expiresAt).toLocaleString()}` : 'None in this browser'],
              ['Duplicate registration', 'One per device fingerprint + token'],
            ])}
            <p className="flex items-start gap-gutter-sm font-body text-body-sm text-on-surface-variant">
              <Icon name="shield" className="mt-0.5 shrink-0 text-[16px]" />
              <span>
                Join tokens are random, single-session, revocable and hashed before storage. Nodes run only the whitelisted{' '}
                <code className="font-mono text-mono-sm">vertex-transform</code> operation in a Web Worker — no arbitrary code — and every result is
                checksum-verified before reassembly.
              </span>
            </p>
          </div>

          <div className="flex flex-col gap-gutter-sm">
            <div className="flex items-center justify-between gap-gutter-md rounded-lg border border-outline-variant bg-surface-container-low p-gutter-md">
              <div>
                <p className="font-title text-title-sm text-on-surface">Revoke Current Session</p>
                <p className="font-body text-body-sm text-on-surface-variant">
                  {session ? `Disconnects all browser nodes in ${session.code} immediately` : 'No active session in this browser to revoke'}
                </p>
              </div>
              <Button variant="destructive" className="shrink-0" onClick={() => void revokeCurrent()} disabled={!session || !hostToken}>
                Revoke
              </Button>
            </div>
            <div className="flex items-center justify-between gap-gutter-md rounded-lg border border-outline-variant bg-surface-container-low p-gutter-md">
              <div>
                <p className="font-title text-title-sm text-on-surface">Clear Activity History</p>
                <p className="font-body text-body-sm text-on-surface-variant">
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

      <section aria-label="Workflow defaults" className="rounded-lg border border-outline-variant bg-surface-container p-gutter-lg">
        <div className="mb-gutter-md flex flex-wrap items-start justify-between gap-gutter-sm">
          <div>
            <SectionPill>Workflow Defaults</SectionPill>
            <p className="mt-gutter-sm font-body text-body-sm text-on-surface-variant">
              Defaults for the next CREATE. Minimum nodes gate processing; preparation seconds are the target window for real analysis, batching, distribution, node execution, collection, and validation.
            </p>
          </div>
          <MonoPill>{workflowSettings.minimumNodes} node minimum · {workflowSettings.preparationSeconds}s</MonoPill>
        </div>
        <WorkflowConfigControls
          value={workflowSettings}
          onChange={(value) => {
            setWorkflowSettings(value);
            setWorkflowMessage(null);
          }}
        />
        <div className="mt-gutter-md flex flex-wrap items-center gap-gutter-sm">
          <Button
            variant="secondary"
            onClick={() => void applyWorkflowToSession()}
            disabled={!session || !hostToken || tasks.length > 0 || applyingWorkflow}
          >
            {applyingWorkflow ? 'Applying…' : 'Apply to current session'}
          </Button>
          <p className="font-body text-body-sm text-on-surface-variant">
            {workflowMessage ??
              (!session
                ? 'No current session; these defaults will be stored when you click CREATE.'
                : tasks.length > 0
                  ? 'Current session is locked because distributed tasks already exist.'
                  : `Can be applied to session ${session.code} before processing starts.`)}
          </p>
        </div>
      </section>

      {/* Upload constraints, same panel language */}
      <section aria-label="Upload constraints" className="rounded-lg border border-outline-variant bg-surface-container p-gutter-lg">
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
        <p className="font-body text-body-sm text-on-surface-variant">
          Resource/display changes apply in this browser. Workflow defaults are stored with a backend session on CREATE, or applied to the current session with the button above.
        </p>
      </section>
    </div>
  );
}
