import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '../ui/button';
import { Input, Label, Switch } from '../ui/primitives';
import { Slider } from '../ui/select-slider';
import {
  DEFAULT_MODEL_TRANSFORM,
  type ModelTransform,
} from '../../lib/reconstructionScene';

export { DEFAULT_MODEL_TRANSFORM, type ModelTransform };

/**
 * Transformation controls (SPEC-V5 §2): Scale X/Y/Z with a uniform
 * toggle, Rotation X/Y/Z in degrees, Position X/Y/Z. Every axis has a
 * slider and a numeric input kept in sync; values support decimals and
 * are validated before they reach the model. The component is fully
 * controlled — it owns no model state and never touches DOM styles; the
 * parent stores the ModelTransform and the viewer applies it to the
 * Three.js group, so controls and rendered model cannot drift apart.
 */

type Axis = 'x' | 'y' | 'z';
type Group = 'scale' | 'rotation' | 'position';

interface AxisConfig {
  label: string;
  unit?: string;
  sliderMin: number;
  sliderMax: number;
  sliderStep: number;
  /** Accepted numeric range; outside it the value is rejected with a message. */
  min: number;
  max: number;
  /** Scale must stay strictly positive (0 collapses, negative mirrors). */
  exclusiveMin?: boolean;
}

const AXES: Record<Group, { title: string; resetLabel: string; config: AxisConfig }> = {
  scale: {
    title: 'Scale',
    resetLabel: 'Reset scale',
    config: {
      label: 'Scale',
      sliderMin: 0.1,
      sliderMax: 3,
      sliderStep: 0.01,
      min: 0,
      max: 10,
      exclusiveMin: true,
    },
  },
  rotation: {
    title: 'Rotation',
    resetLabel: 'Reset rotation',
    config: {
      label: 'Rotation',
      unit: '°',
      sliderMin: -180,
      sliderMax: 180,
      sliderStep: 0.5,
      min: -720,
      max: 720,
    },
  },
  position: {
    title: 'Position',
    resetLabel: 'Reset position',
    config: {
      label: 'Position',
      sliderMin: -5,
      sliderMax: 5,
      sliderStep: 0.05,
      min: -100,
      max: 100,
    },
  },
};

const AXIS_NAMES: Record<Axis, string> = { x: 'X', y: 'Y', z: 'Z' };

/** Validate one numeric field. Returns an error message or null. */
export function validateTransformValue(
  group: Group,
  raw: string,
): { value: number } | { error: string } {
  const cfg = AXES[group].config;
  const trimmed = raw.trim();
  if (trimmed === '' || trimmed === '-' || trimmed === '.' || trimmed === '-.') {
    return { error: 'Enter a number.' };
  }
  const value = Number(trimmed);
  if (!Number.isFinite(value)) return { error: `"${raw}" is not a number.` };
  if (cfg.exclusiveMin ? value <= cfg.min : value < cfg.min) {
    return {
      error:
        group === 'scale'
          ? 'Scale must be greater than 0.'
          : `${cfg.label} must be at least ${cfg.min}${cfg.unit ?? ''}.`,
    };
  }
  if (value > cfg.max) {
    return { error: `${cfg.label} must be at most ${cfg.max}${cfg.unit ?? ''}.` };
  }
  return { value };
}

function formatValue(value: number): string {
  return String(Math.round(value * 10000) / 10000);
}

function AxisControl({
  group,
  axis,
  value,
  disabled,
  onChange,
}: {
  group: Group;
  axis: Axis;
  value: number;
  disabled?: boolean;
  onChange: (value: number) => void;
}) {
  const cfg = AXES[group].config;
  const name = `${cfg.label} ${AXIS_NAMES[axis]}`;
  const baseId = useId();
  const inputId = `${baseId}-input`;
  const errorId = `${baseId}-error`;
  const [draft, setDraft] = useState(() => formatValue(value));
  const [error, setError] = useState<string | null>(null);
  // Last value this control emitted, so external changes (reset, uniform
  // sync from a sibling axis) overwrite the draft but our own typing —
  // including an in-progress invalid entry — is never clobbered.
  const lastEmitted = useRef(value);

  useEffect(() => {
    if (value !== lastEmitted.current) {
      lastEmitted.current = value;
      setDraft(formatValue(value));
      setError(null);
    }
  }, [value]);

  function handleInput(raw: string) {
    setDraft(raw);
    const result = validateTransformValue(group, raw);
    if ('error' in result) {
      setError(result.error);
      return;
    }
    setError(null);
    lastEmitted.current = result.value;
    onChange(result.value);
  }

  function handleSlider(next: number) {
    const rounded = Math.round(next * 10000) / 10000;
    lastEmitted.current = rounded;
    setDraft(formatValue(rounded));
    setError(null);
    onChange(rounded);
  }

  return (
    <div className="min-w-0">
      <div className="grid grid-cols-1 items-center gap-gutter-sm min-[420px]:grid-cols-[76px_minmax(0,1fr)_104px]">
        <Label htmlFor={inputId} className="mb-0">
          {name}
          {cfg.unit ? ` (${cfg.unit})` : ''}
        </Label>
        <Slider
          aria-label={`${name} slider`}
          min={cfg.sliderMin}
          max={cfg.sliderMax}
          step={cfg.sliderStep}
          value={[Math.min(cfg.sliderMax, Math.max(cfg.sliderMin, value))]}
          disabled={disabled}
          onValueChange={([v]) => handleSlider(v)}
          className="min-w-0"
        />
        <Input
          id={inputId}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          value={draft}
          disabled={disabled}
          aria-invalid={error != null}
          aria-describedby={error ? errorId : undefined}
          onChange={(e) => handleInput(e.target.value)}
          onBlur={() => {
            if (!error) setDraft(formatValue(value));
          }}
          className="h-9 min-w-0 font-mono tabular-nums"
        />
      </div>
      {error && (
        <p id={errorId} role="alert" className="mt-gutter-xs font-body text-body-sm text-on-surface">
          {name}: {error}
        </p>
      )}
    </div>
  );
}

export interface TransformControlsProps {
  value: ModelTransform;
  onChange: (next: ModelTransform) => void;
  disabled?: boolean;
}

export function TransformControls({ value, onChange, disabled }: TransformControlsProps) {
  const uniformId = useId();

  function setAxis(group: Group, axis: Axis, next: number) {
    if (group === 'scale' && value.uniformScale) {
      onChange({ ...value, scale: { x: next, y: next, z: next } });
      return;
    }
    onChange({ ...value, [group]: { ...value[group], [axis]: next } });
  }

  function setUniform(uniformScale: boolean) {
    // Turning uniform on immediately syncs Y/Z to X so the toggle, the
    // numeric fields and the rendered model all agree.
    onChange(
      uniformScale
        ? {
            ...value,
            uniformScale,
            scale: { x: value.scale.x, y: value.scale.x, z: value.scale.x },
          }
        : { ...value, uniformScale },
    );
  }

  function resetGroup(group: Group) {
    onChange({ ...value, [group]: { ...DEFAULT_MODEL_TRANSFORM[group] } });
  }

  return (
    <div className="flex min-w-0 flex-col gap-gutter-lg">
      <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
        <h3 className="font-title text-title-sm text-on-surface">Transform</h3>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={disabled}
          onClick={() =>
            onChange({
              scale: { x: 1, y: 1, z: 1 },
              rotation: { x: 0, y: 0, z: 0 },
              position: { x: 0, y: 0, z: 0 },
              uniformScale: value.uniformScale,
            })
          }
        >
          Reset all
        </Button>
      </div>

      {(Object.keys(AXES) as Group[]).map((group) => (
        <div key={group} role="group" aria-label={AXES[group].title} className="min-w-0">
          <div className="mb-gutter-sm flex flex-wrap items-center justify-between gap-gutter-sm">
            <span className="font-label text-label-lg text-on-surface">
              {AXES[group].title}
              {group === 'rotation' ? ' (degrees)' : ''}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={disabled}
              onClick={() => resetGroup(group)}
            >
              {AXES[group].resetLabel}
            </Button>
          </div>
          {group === 'scale' && (
            <div className="mb-gutter-sm flex items-center gap-gutter-sm">
              <Switch
                id={uniformId}
                checked={value.uniformScale}
                disabled={disabled}
                onCheckedChange={setUniform}
                aria-label="Uniform scale"
              />
              <Label htmlFor={uniformId} className="mb-0">
                Uniform scale
              </Label>
              {value.uniformScale && (
                <span className="font-body text-body-sm text-on-surface-variant">
                  All axes stay equal
                </span>
              )}
            </div>
          )}
          <div className="flex min-w-0 flex-col gap-gutter-sm">
            {(['x', 'y', 'z'] as Axis[]).map((axis) => (
              <AxisControl
                key={axis}
                group={group}
                axis={axis}
                value={value[group][axis]}
                disabled={disabled}
                onChange={(next) => setAxis(group, axis, next)}
              />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
