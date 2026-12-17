import { lazy, Suspense, useRef, useState } from 'react';
import { formatNumber } from '../../lib/utils';
import { Badge } from '../ui/badge';
import { Icon } from '../common/Icon';

const ModelViewer = lazy(() => import('./ModelViewer').then((m) => ({ default: m.ModelViewer })));

/** Clamp a divider position to 2–98% so both sides stay inspectable. */
export function clampDivider(pct: number): number {
  return Math.min(98, Math.max(2, pct));
}

/**
 * Before/after comparison (export results language): two R3F viewports with a
 * draggable divider. Left = original vertices (muted), right = the real
 * reconstructed transformed vertices (active). Drag with pointer, or use
 * the labelled range control (keyboard accessible). The two cameras are
 * independent — orbit each side separately.
 */
export function CompareViewer({
  original,
  transformed,
  maxDiff,
  withinTolerance,
  height = 360,
}: {
  original: Float32Array;
  transformed: Float32Array;
  maxDiff?: number | null;
  withinTolerance?: boolean | null;
  height?: number;
}) {
  const [pos, setPos] = useState(50);
  const frameRef = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);

  function move(clientX: number) {
    const rect = frameRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return;
    setPos(clampDivider(((clientX - rect.left) / rect.width) * 100));
  }

  return (
    <div>
      <div
        ref={frameRef}
        className="relative touch-none select-none overflow-hidden rounded-md"
        style={{ height }}
        onPointerDown={(e) => {
          dragging.current = true;
          (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
          move(e.clientX);
        }}
        onPointerMove={(e) => dragging.current && move(e.clientX)}
        onPointerUp={() => (dragging.current = false)}
        onPointerCancel={() => (dragging.current = false)}
      >
        {/* Right layer: transformed (reconstructed) vertices */}
        <div className="absolute inset-0">
          <Suspense fallback={<div className="flex h-full items-center justify-center bg-surface-container-low font-body text-body-sm text-on-surface-variant">Loading viewer…</div>}>
            <ModelViewer vertices={transformed} pointsColor="#18181B" height={height} />
          </Suspense>
        </div>
        {/* Left layer: original vertices, clipped at the divider */}
        <div className="absolute inset-0" style={{ clipPath: `inset(0 ${100 - pos}% 0 0)` }}>
          <Suspense fallback={<div className="flex h-full items-center justify-center bg-surface-container-low font-body text-body-sm text-on-surface-variant">Loading viewer…</div>}>
            <ModelViewer vertices={original} pointsColor="#A1A1AA" height={height} />
          </Suspense>
        </div>

        <span className="absolute left-3 top-3 rounded-full border border-outline-variant bg-surface-container px-2.5 py-1 font-label text-label-sm text-on-surface">
          Original · <span className="font-mono tabular-nums">{formatNumber(original.length / 3)} verts</span>
        </span>
        <span className="absolute right-3 top-3 rounded-full bg-primary px-2.5 py-1 font-label text-label-sm text-on-primary">
          Transformed · <span className="font-mono tabular-nums">{formatNumber(transformed.length / 3)} verts</span>
        </span>

        <div aria-hidden className="absolute inset-y-0 w-0.5 bg-primary" style={{ left: `${pos}%` }} />
        <div
          aria-hidden
          className="absolute top-1/2 flex h-10 w-10 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-outline-variant bg-surface-container text-on-surface shadow"
          style={{ left: `${pos}%` }}
        >
          <Icon name="swap_horiz" className="text-[20px]" />
        </div>
      </div>

      <div className="mt-gutter-md flex flex-wrap items-center gap-gutter-md">
        <label className="flex min-w-56 flex-1 items-center gap-gutter-md font-body text-body-sm text-on-surface-variant">
          Comparison divider
          <input
            type="range"
            min={2}
            max={98}
            value={Math.round(pos)}
            onChange={(e) => setPos(clampDivider(Number(e.target.value)))}
            aria-label="Comparison divider position"
            className="flex-1 accent-[#18181B]"
          />
          <span className="font-mono text-mono-sm tabular-nums">{Math.round(pos)}%</span>
        </label>
        {maxDiff != null && (
          <Badge variant={withinTolerance ? 'success' : 'danger'} className="font-mono">
            Δ max {maxDiff.toExponential(2)} {withinTolerance ? '≤ 1e-5 ✓' : '> 1e-5 ✗'}
          </Badge>
        )}
      </div>
      <p className="mt-gutter-xs font-body text-body-sm text-on-surface-variant">Drag the divider to compare. Each viewport orbits independently — drag inside a side to rotate it.</p>
    </div>
  );
}
