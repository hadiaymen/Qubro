import { useRef, useState, lazy, Suspense } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { validateGlbFile, parseGlb, GlbError, makeTestGlb, isGlbMagic } from '../utils/glb';
import { useQubro } from '../store/qubro';
import { api, ApiError } from '../services/api';
import { Button } from '../components/ui/button';
import { Alert, Input, Label } from '../components/ui/primitives';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select-slider';
import { Slider } from '../components/ui/select-slider';
import { MonoPill, SectionPill } from '../components/common/AppShell';
import { Icon } from '../components/common/Icon';
import { cn, formatBytes, formatNumber } from '../lib/utils';
import type { TransformDescriptor } from '@qubro/shared';
import { transformVertices } from '@qubro/shared';

const ModelViewer = lazy(() => import('../components/models/ModelViewer').then((m) => ({ default: m.ModelViewer })));

type CheckState = 'pass' | 'fail' | 'pending';
interface Checks { fileType: CheckState; size: CheckState; magic: CheckState; geometry: CheckState }
const NO_CHECKS: Checks = { fileType: 'pending', size: 'pending', magic: 'pending', geometry: 'pending' };

const OPERATIONS: Array<{ value: TransformDescriptor['type']; label: string }> = [
  { value: 'scale', label: 'Scale' },
  { value: 'rotate', label: 'Rotate' },
  { value: 'translate', label: 'Translate' },
  { value: 'custom-matrix', label: 'Custom 4×4 Matrix' },
];

function defaultTransform(type: TransformDescriptor['type']): TransformDescriptor {
  if (type === 'scale') return { type: 'scale', scale: [1.5, 1.5, 1.5] };
  if (type === 'rotate') return { type: 'rotate', rotate: { x: 0, y: 0.6, z: 0 } };
  if (type === 'translate') return { type: 'translate', translate: [0.5, 0, 0] };
  return { type: 'custom-matrix', matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] };
}

/**
 * GLB Workspace (binding-03): 3D viewport panel + dashed upload panel on
 * the left, asset telemetry + processing operation on the right. The
 * design's dummy operations (AO bake, decimation, lightmap raytracing)
 * are replaced with the real vertex-transform operations; telemetry is
 * parsed from the actual file, or an honest "—".
 */
export function ModelPage() {
  const navigate = useNavigate();
  const model = useQubro((s) => s.model);
  const setModel = useQubro((s) => s.setModel);
  const transform = useQubro((s) => s.transform);
  const setTransform = useQubro((s) => s.setTransform);
  const resourceMode = useQubro((s) => s.resourceMode);
  const setSession = useQubro((s) => s.setSession);
  const addActivity = useQubro((s) => s.addActivity);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [checks, setChecks] = useState<Checks>(model ? { fileType: 'pass', size: 'pass', magic: 'pass', geometry: 'pass' } : NO_CHECKS);
  const [showAfter, setShowAfter] = useState(false);
  const [wireframe, setWireframe] = useState(false);
  const [showBounds, setShowBounds] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const createSession = useMutation({
    mutationFn: () =>
      api.createSession({
        resourceMode,
        ...(model ? { modelName: model.name, vertexCount: model.stats.vertices, transform } : {}),
      }),
    onSuccess: (res) => {
      setSession(res.session, res.joinToken, res.hostToken);
      addActivity('session:created', `Session ${res.session.code} created`);
      navigate(`/dashboard/session/${res.session.id}?tab=pairing`);
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : (e as Error).message),
  });

  async function handleBuffer(name: string, sizeBytes: number, buffer: ArrayBuffer) {
    setError(null);
    setLoading(true);
    const magicOk = isGlbMagic(buffer);
    setChecks((c) => ({ ...c, magic: magicOk ? 'pass' : 'fail', geometry: 'pending' }));
    try {
      const parsed = await parseGlb(buffer);
      const previous = useQubro.getState().model;
      if (previous) URL.revokeObjectURL(previous.objectUrl);
      const objectUrl = URL.createObjectURL(new Blob([buffer], { type: 'model/gltf-binary' }));
      setModel({ name, sizeBytes, stats: parsed.stats, vertices: parsed.vertices, objectUrl, transformedVertices: null, comparison: null });
      setChecks({ fileType: 'pass', size: 'pass', magic: 'pass', geometry: 'pass' });
      setShowAfter(false);
    } catch (e) {
      setChecks((c) => ({ ...c, geometry: 'fail' }));
      setError(e instanceof GlbError ? e.message : `Failed to parse GLB: ${(e as Error).message}`);
    } finally {
      setLoading(false);
    }
  }

  async function handleFile(file: File) {
    const err = validateGlbFile(file);
    setChecks({
      fileType: /\.glb$/i.test(file.name) ? 'pass' : 'fail',
      size: file.size <= 50 * 1024 * 1024 ? 'pass' : 'fail',
      magic: 'pending',
      geometry: 'pending',
    });
    if (err) {
      setError(err);
      return;
    }
    const buffer = await file.arrayBuffer();
    await handleBuffer(file.name, file.size, buffer);
  }

  function loadDemoModel() {
    const buf = makeTestGlb();
    setChecks({ fileType: 'pass', size: 'pass', magic: 'pending', geometry: 'pending' });
    void handleBuffer('demo-triangle.glb', buf.byteLength, buf);
  }

  function runLocalBaseline() {
    if (!model) return;
    const out = transformVertices(model.vertices, transform);
    useQubro.getState().setTransformed(out, null);
    setShowAfter(true);
  }

  const t = transform;
  const checkRows: Array<[string, CheckState]> = [
    ['File type .glb', checks.fileType],
    ['Size under 50 MB', checks.size],
    ['Valid glTF magic bytes', checks.magic],
    ['Parseable geometry', checks.geometry],
  ];
  const telemetry: Array<[string, string]> = [
    ['FILE SIZE', model ? formatBytes(model.sizeBytes) : '—'],
    ['MESH COUNT', model ? formatNumber(model.stats.meshes) : '—'],
    ['VERTEX COUNT', model ? formatNumber(model.stats.vertices) : '—'],
    ['TRIANGLE COUNT', model ? formatNumber(model.stats.triangles) : '—'],
    ['DIMENSIONS', model ? model.stats.boundingBox.size.map((n) => n.toFixed(2)).join(' × ') : '—'],
    ['TEXTURES', model ? String(model.stats.textures) : '—'],
    ['MATERIALS', model ? String(model.stats.materials) : '—'],
    ['ANIMATIONS', model ? String(model.stats.animations) : '—'],
  ];

  const viewToggle = (label: string, active: boolean, onClick: () => void) => (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        'rounded-full px-gutter-md py-gutter-xs font-label text-label-sm uppercase transition-colors duration-state-change',
        active ? 'bg-active-element text-on-active-element' : 'border-2 border-secondary-border bg-secondary-panel text-primary-text hover:bg-panel-highlight',
      )}
    >
      {label}
    </button>
  );

  return (
    <div className="flex flex-col gap-gutter-md">
      <h1 className="sr-only">GLB Workspace</h1>
      {error && (
        <Alert tone="danger">
          {error}
          <span className="mt-gutter-xs block font-mono text-mono-sm text-secondary-text">Invalid files are rejected before upload — only binary .GLB is accepted.</span>
        </Alert>
      )}

      <div className="grid flex-1 grid-cols-1 gap-gutter-md lg:grid-cols-12">
        {/* Left: viewport + upload */}
        <section className="flex flex-col gap-gutter-md lg:col-span-8">
          <div className="flex min-h-[440px] flex-1 flex-col justify-between gap-gutter-md rounded-lg border-4 border-primary-border bg-primary-panel p-gutter-lg">
            <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
              <div className="flex min-w-0 items-center gap-gutter-sm">
                <SectionPill>3D Viewport</SectionPill>
                <span className="truncate font-mono text-mono-md text-primary-text">{model?.name ?? 'No model loaded'}</span>
              </div>
              <div className="flex flex-wrap items-center gap-gutter-xs">
                {viewToggle('Wireframe', wireframe, () => setWireframe(true))}
                {viewToggle('Shaded', !wireframe, () => setWireframe(false))}
                {viewToggle('Bounds', showBounds, () => setShowBounds((b) => !b))}
                {model?.transformedVertices && (
                  <>
                    {viewToggle('Before', !showAfter, () => setShowAfter(false))}
                    {viewToggle('After', showAfter, () => setShowAfter(true))}
                  </>
                )}
              </div>
            </div>

            <div className="relative flex flex-1 items-center justify-center rounded-md border-2 border-secondary-border bg-main-bg p-gutter-lg">
              {model ? (
                <div className="w-full">
                  <Suspense fallback={<div className="flex h-[440px] items-center justify-center font-body text-body-sm text-secondary-text">Loading 3D viewer…</div>}>
                    <ModelViewer url={model.objectUrl} transformedVertices={model.transformedVertices} showTransformed={showAfter} wireframe={wireframe} height={440} />
                  </Suspense>
                </div>
              ) : (
                <div className="flex flex-col items-center gap-gutter-md text-center">
                  <svg viewBox="0 0 100 80" className="h-24 w-32" aria-hidden="true">
                    <polygon points="50,10 82,28 82,58 50,74 18,58 18,28" fill="none" stroke="#686868" strokeWidth="2" strokeDasharray="4 4" />
                    <polyline points="18,28 50,44 82,28" fill="none" stroke="#686868" strokeWidth="1.5" />
                    <line x1="50" y1="44" x2="50" y2="74" stroke="#686868" strokeWidth="1.5" />
                  </svg>
                  <p className="font-body text-body-sm text-secondary-text">No model loaded — upload a .GLB file below.</p>
                </div>
              )}
              {model && showBounds && (
                <span className="absolute left-4 top-3 rounded-full border-2 border-secondary-border bg-primary-panel px-gutter-md py-gutter-xs font-mono text-mono-sm tabular-nums text-primary-text">
                  Bounds {model.stats.boundingBox.size.map((n) => n.toFixed(2)).join(' × ')}
                </span>
              )}
              {model && (
                <span className="absolute bottom-3 left-4 font-mono text-mono-sm uppercase text-secondary-text">Orbit: Drag · Zoom: Scroll</span>
              )}
            </div>
          </div>

          {/* Upload (dashed panel) */}
          <div
            role="button"
            tabIndex={0}
            aria-label="Drop a GLB file here or browse files"
            onClick={() => fileRef.current?.click()}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && fileRef.current?.click()}
            onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              const f = e.dataTransfer.files?.[0];
              if (f) void handleFile(f);
            }}
            className={cn(
              'flex cursor-pointer flex-wrap items-center justify-between gap-gutter-md rounded-lg border-4 border-dashed p-gutter-lg transition-colors duration-state-change',
              dragging ? 'border-primary-border bg-secondary-panel' : 'border-primary-border bg-primary-panel hover:bg-secondary-panel',
            )}
          >
            <input
              ref={fileRef}
              type="file"
              accept=".glb,model/gltf-binary"
              className="hidden"
              aria-label="Choose GLB file"
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleFile(f);
                e.target.value = '';
              }}
            />
            <div className="flex items-center gap-gutter-md">
              <span className="flex h-11 w-11 items-center justify-center rounded-full border-2 border-primary-border bg-secondary-panel">
                <Icon name={loading ? 'progress_activity' : 'upload_file'} className={cn('text-[22px]', loading && 'animate-spin')} />
              </span>
              <div>
                <p className="font-title text-title-sm text-primary-text">{loading ? 'Parsing GLB…' : 'Drop .GLB asset here'}</p>
                <p className="font-body text-body-sm text-secondary-text">Binary glTF 2.0 up to 50 MB · validated locally before distribution</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-gutter-sm">
              <Button
                variant="secondary"
                disabled={loading}
                onClick={(e) => { e.stopPropagation(); fileRef.current?.click(); }}
              >
                Browse File
              </Button>
              <Button
                variant="outline"
                disabled={loading}
                onClick={(e) => { e.stopPropagation(); loadDemoModel(); }}
              >
                Load demo triangle
              </Button>
            </div>
            {loading && <p className="w-full font-body text-body-sm text-secondary-text" role="status">Parsing locally — large models can take a few seconds.</p>}
          </div>
        </section>

        {/* Right: telemetry + operation */}
        <aside className="flex flex-col justify-between gap-gutter-md rounded-lg border-4 border-primary-border bg-primary-panel p-gutter-lg lg:col-span-4">
          <div className="flex flex-col gap-gutter-md">
            <SectionPill>Asset Telemetry</SectionPill>
            <div className="flex flex-col gap-gutter-sm rounded-md border-2 border-secondary-border bg-secondary-panel p-gutter-md">
              {telemetry.map(([label, value]) => (
                <div key={label} className="flex justify-between gap-gutter-sm">
                  <span className="font-label text-label-sm text-secondary-text">{label}</span>
                  <span className="font-mono text-mono-sm tabular-nums text-primary-text">{value}</span>
                </div>
              ))}
            </div>
            {model?.comparison && (
              <Alert tone={model.comparison.withinTolerance ? 'info' : 'danger'}>
                Distributed vs local: max diff <span className="font-mono text-mono-sm">{model.comparison.maxDiff.toExponential(2)}</span> —{' '}
                {model.comparison.withinTolerance ? 'within 1e-5 tolerance ✓' : 'EXCEEDS tolerance — do not trust this run'}
              </Alert>
            )}

            <div className="flex flex-col gap-gutter-sm">
              <span className="font-label text-label-sm uppercase text-secondary-text">Processing Operation</span>
              <div role="radiogroup" aria-label="Transform operation" className="flex flex-col gap-gutter-sm">
                {OPERATIONS.map((op) => {
                  const selected = t.type === op.value;
                  return (
                    <button
                      key={op.value}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => setTransform(defaultTransform(op.value))}
                      className={cn(
                        'flex items-center justify-between rounded-full border-2 px-gutter-md py-gutter-sm transition-colors duration-state-change',
                        selected
                          ? 'border-primary-border bg-active-element text-on-active-element'
                          : 'border-secondary-border bg-secondary-panel text-primary-text hover:bg-panel-highlight',
                      )}
                    >
                      <span className="font-title text-title-sm">{op.label}</span>
                      {selected ? (
                        <Icon name="check_circle" className="text-[18px]" />
                      ) : (
                        <span aria-hidden className="h-4 w-4 rounded-full border-2 border-secondary-border" />
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="rounded-md border-2 border-secondary-border bg-secondary-panel p-gutter-md">
                <Label>Operation</Label>
                <Select value={t.type} onValueChange={(v) => setTransform(defaultTransform(v as TransformDescriptor['type']))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="scale">Scale</SelectItem>
                    <SelectItem value="rotate">Rotate</SelectItem>
                    <SelectItem value="translate">Translate</SelectItem>
                    <SelectItem value="custom-matrix">Custom 4×4 matrix</SelectItem>
                  </SelectContent>
                </Select>
                <div className="mt-gutter-md">
                  {t.type === 'scale' && (
                    <>
                      <Label>Scale factor (uniform): <span className="font-mono text-mono-sm">{t.scale?.[0]?.toFixed(2)}×</span></Label>
                      <Slider min={0.1} max={3} step={0.05} value={[t.scale?.[0] ?? 1.5]} onValueChange={([v]) => setTransform({ type: 'scale', scale: [v, v, v] })} aria-label="Scale factor" />
                    </>
                  )}
                  {t.type === 'rotate' && (
                    <>
                      <Label>Rotate Y (radians): <span className="font-mono text-mono-sm">{(t.rotate?.y ?? 0).toFixed(2)}</span></Label>
                      <Slider min={-Math.PI} max={Math.PI} step={0.05} value={[t.rotate?.y ?? 0]} onValueChange={([v]) => setTransform({ type: 'rotate', rotate: { x: t.rotate?.x ?? 0, y: v, z: t.rotate?.z ?? 0 } })} aria-label="Rotate Y" />
                    </>
                  )}
                  {t.type === 'translate' && (
                    <>
                      <Label>Translate X</Label>
                      <Input type="number" step={0.1} value={t.translate?.[0] ?? 0} onChange={(e) => setTransform({ type: 'translate', translate: [Number(e.target.value), t.translate?.[1] ?? 0, t.translate?.[2] ?? 0] })} />
                    </>
                  )}
                  {t.type === 'custom-matrix' && (
                    <>
                      <Label>Matrix (16 numbers, column-major, comma-separated)</Label>
                      <Input key={(t.matrix ?? []).join(',')} className="font-mono text-mono-sm" defaultValue={(t.matrix ?? []).join(', ')} onBlur={(e) => {
                        const nums = e.target.value.split(',').map((s) => Number(s.trim()));
                        if (nums.length === 16 && nums.every(Number.isFinite)) { setError(null); setTransform({ type: 'custom-matrix', matrix: nums }); }
                        else setError('Custom matrix needs exactly 16 finite numbers.');
                      }} />
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-gutter-sm">
            <Button size="lg" className="w-full" onClick={() => createSession.mutate()} disabled={!model || createSession.isPending}>
              {createSession.isPending ? 'Creating…' : 'START PROCESSING'}
            </Button>
            {!model && <p className="text-center font-body text-body-sm text-secondary-text">Upload a GLB model to start processing.</p>}
            <Button variant="outline" className="w-full" onClick={runLocalBaseline} disabled={!model}>
              Run local baseline
            </Button>
            <Link to="/dashboard" className="inline-flex items-center justify-center gap-gutter-xs font-label text-label-sm uppercase text-secondary-text transition-colors duration-state-change hover:text-primary-text">
              <Icon name="arrow_back" className="text-[14px]" /> Back to dashboard
            </Link>
          </div>
        </aside>
      </div>

      {/* Validation + scene graph, same panel language */}
      <div className="grid grid-cols-1 gap-gutter-md lg:grid-cols-2">
        <section aria-label="Validation checklist" className="rounded-lg border-4 border-primary-border bg-primary-panel p-gutter-lg">
          <div className="flex items-center justify-between gap-gutter-sm">
            <SectionPill>Validation</SectionPill>
            <MonoPill>{model ? 'GLB Parsed' : 'Awaiting File'}</MonoPill>
          </div>
          <ul className="mt-gutter-md space-y-gutter-sm font-body text-body-md">
            {checkRows.map(([label, state]) => (
              <li key={label} className="flex items-center gap-gutter-sm">
                <Icon
                  name={state === 'pass' ? 'check_circle' : state === 'fail' ? 'cancel' : 'radio_button_unchecked'}
                  className={cn('text-[18px]', state === 'pending' && 'text-muted-text')}
                />
                <span className={state === 'pending' ? 'text-secondary-text' : undefined}>{label}</span>
                <span className="ml-auto font-mono text-mono-sm uppercase text-secondary-text">
                  {state === 'pass' ? 'Pass' : state === 'fail' ? 'Fail' : 'Pending'}
                </span>
              </li>
            ))}
          </ul>
        </section>

        <section aria-label="Scene graph" className="rounded-lg border-4 border-primary-border bg-primary-panel p-gutter-lg">
          <SectionPill>Scene Graph{model ? ` · ${model.stats.hierarchy.length} Nodes` : ''}</SectionPill>
          <div className="mt-gutter-md max-h-40 overflow-auto rounded-md border-2 border-secondary-border bg-secondary-panel p-gutter-md font-mono text-mono-sm leading-relaxed text-secondary-text">
            {model
              ? model.stats.hierarchy.length
                ? model.stats.hierarchy.map((h, i) => <div key={i}>{h}</div>)
                : 'No named nodes in this GLB.'
              : 'Upload a GLB model to see its scene graph.'}
          </div>
        </section>
      </div>
    </div>
  );
}
