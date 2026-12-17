import { Icon } from '../common/Icon';
import { Input, Label } from '../ui/primitives';
import { Slider } from '../ui/select-slider';
import { cn } from '../../lib/utils';
import {
  WORKFLOW_LIMITS,
  normalizeWorkflowSettings,
  type WorkflowSettings,
} from '../../lib/workflow';

export const WORKFLOW_STAGES = [
  'Upload',
  'Device Connection',
  'Processing',
  'Reconstruction',
  'Interactive 3D Viewer',
] as const;

export function WorkflowStageRail({ current }: { current: 1 | 2 | 3 | 4 | 5 }) {
  return (
    <nav aria-label="QUBRO workflow stages" className="rounded-lg border border-outline-variant bg-surface-container p-gutter-md">
      <ol className="grid grid-cols-2 gap-gutter-sm sm:grid-cols-5">
        {WORKFLOW_STAGES.map((label, index) => {
          const stage = index + 1;
          const complete = stage < current;
          const active = stage === current;
          return (
            <li
              key={label}
              aria-current={active ? 'step' : undefined}
              className={cn(
                'flex min-w-0 items-center gap-gutter-sm rounded-lg border px-3 py-2.5',
                active
                  ? 'border-primary bg-primary text-primary-foreground'
                  : complete
                    ? 'border-outline-variant bg-surface-container-low text-on-surface'
                    : 'border-outline-variant bg-surface-container text-on-surface-variant',
              )}
            >
              <span
                className={cn(
                  'flex h-6 w-6 shrink-0 items-center justify-center rounded-full border font-mono text-mono-sm',
                  active ? 'border-primary-foreground/40' : 'border-outline-variant',
                )}
              >
                {complete ? <Icon name="check" className="text-[15px]" /> : stage}
              </span>
              <span className="min-w-0">
                <span className="block font-label text-label-sm uppercase opacity-70">Stage {stage}</span>
                <span className="block truncate font-title text-title-sm">{label}</span>
              </span>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

export function WorkflowConfigControls({
  value,
  onChange,
  disabled = false,
  compact = false,
}: {
  value: WorkflowSettings;
  onChange: (value: WorkflowSettings) => void;
  disabled?: boolean;
  compact?: boolean;
}) {
  const update = (patch: Partial<WorkflowSettings>) =>
    onChange(normalizeWorkflowSettings({ ...value, ...patch }));

  return (
    <div className={cn('grid gap-gutter-md', compact ? 'sm:grid-cols-2' : 'md:grid-cols-2')}>
      <div className="flex flex-col gap-gutter-sm rounded-lg border border-outline-variant bg-surface-container-low p-gutter-md">
        <div className="flex items-start justify-between gap-gutter-md">
          <div>
            <Label htmlFor="minimum-nodes">Minimum connected nodes</Label>
            <p className="mt-1 font-body text-body-sm text-on-surface-variant">
              Processing stays locked until this many real devices are online.
            </p>
          </div>
          <Input
            id="minimum-nodes"
            aria-label="Minimum connected nodes"
            type="number"
            inputMode="numeric"
            min={WORKFLOW_LIMITS.minimumNodes.min}
            max={WORKFLOW_LIMITS.minimumNodes.max}
            step={1}
            value={value.minimumNodes}
            disabled={disabled}
            onChange={(event) => update({ minimumNodes: Number(event.target.value) })}
            className="w-20 shrink-0 text-center"
          />
        </div>
        <Slider
          aria-label="Minimum connected nodes slider"
          min={WORKFLOW_LIMITS.minimumNodes.min}
          max={WORKFLOW_LIMITS.minimumNodes.max}
          step={1}
          value={[value.minimumNodes]}
          disabled={disabled}
          onValueChange={([minimumNodes]) => update({ minimumNodes })}
        />
        <p className="font-mono text-mono-sm text-on-surface-variant">
          {value.minimumNodes} node{value.minimumNodes === 1 ? '' : 's'} required before Start Processing unlocks
        </p>
      </div>

      <div className="flex flex-col gap-gutter-sm rounded-lg border border-outline-variant bg-surface-container-low p-gutter-md">
        <div className="flex items-start justify-between gap-gutter-md">
          <div>
            <Label htmlFor="preparation-seconds">Preparation target (seconds)</Label>
            <p className="mt-1 font-body text-body-sm text-on-surface-variant">
              Real geometry analysis, batching, distribution, execution, collection, and validation run during this window.
            </p>
          </div>
          <Input
            id="preparation-seconds"
            aria-label="Preparation target in seconds"
            type="number"
            inputMode="numeric"
            min={WORKFLOW_LIMITS.preparationSeconds.min}
            max={WORKFLOW_LIMITS.preparationSeconds.max}
            step={1}
            value={value.preparationSeconds}
            disabled={disabled}
            onChange={(event) => update({ preparationSeconds: Number(event.target.value) })}
            className="w-20 shrink-0 text-center"
          />
        </div>
        <Slider
          aria-label="Preparation target slider"
          min={0}
          max={120}
          step={1}
          value={[Math.min(120, value.preparationSeconds)]}
          disabled={disabled}
          onValueChange={([preparationSeconds]) => update({ preparationSeconds })}
        />
        <p className="font-mono text-mono-sm text-on-surface-variant">
          Default 45s · finishes early only when validated work is actually complete
        </p>
      </div>
    </div>
  );
}
