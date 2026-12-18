import { useRef, useState } from 'react';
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
import { WorkflowConfigControls, WorkflowStageRail } from '../components/workflow/WorkflowChrome';
import { cn, formatBytes, formatNumber } from '../lib/utils';
import type { TransformDescriptor } from '@qubro/shared';

type CheckState = 'pass' | 'fail' | 'pending';
interface Checks {
  fileType: CheckState;
  size: CheckState;
  magic: CheckState;
  geometry: CheckState;
  supported: CheckState;
}
const NO_CHECKS: Checks = {
  fileType: 'pending',
  size: 'pending',
  magic: 'pending',
  geometry: 'pending',
  supported: 'pending',
};
const PASS_CHECKS: Checks = {
  fileType: 'pass',
  size: 'pass',
  magic: 'pass',
  geometry: 'pass',
  supported: 'pass',
};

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

function transformIsFinite(transform: TransformDescriptor): boolean {
  const values =
    transform.type === 'scale'
      ? transform.scale
      : transform.type === 'translate'
        ? transform.translate
        : transform.type === 'rotate'
          ? [transform.rotate?.x, transform.rotate?.y, transform.rotate?.z]
          : transform.matrix;
  return Boolean(values?.length) && values!.every((value) => Number.isFinite(value));
}

/**
 * Stage 1 — Upload.
 *
 * The parsed GLB scene and packed vertices are held internally only.
 * No canvas, thumbnail, or original-model preview is rendered here;
 * the first visualization is the distributed reconstruction reveal.
 */
export function ModelPage() {
  const navigate = useNavigate();
  const model = useQubro((s) => s.model);
  const setModel = useQubro((s) => s.setModel);
  const transform = useQubro((s) => s.transform);
  const setTransform = useQubro((s) => s.setTransform);
  const resourceMode = useQubro((s) => s.resourceMode);
  const workflowSettings = useQubro((s) => s.workflowSettings);
  const setWorkflowSettings = useQubro((s) => s.setWorkflowSettings);
  const session = useQubro((s) => s.session);
  const hostToken = useQubro((s) => s.hostToken);
  const tasks = useQubro((s) => s.tasks);
  const setSession = useQubro((s) => s.setSession);
  const addActivity = useQubro((s) => s.addActivity);
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [uploadInfo, setUploadInfo] = useState<{ name: string; sizeBytes: number; status: string } | null>(
    model ? { name: model.name, sizeBytes: model.sizeBytes, status: 'Validated · held internally' } : null,
  );
  const [checks, setChecks] = useState<Checks>(model ? PASS_CHECKS : NO_CHECKS);
  const fileRef = useRef<HTMLInputElement>(null);
  const uploadSeqRef = useRef(0);

  const unsupportedFeatures = model?.stats.unsupportedFeatures ?? [];
  const notices = model?.stats.notices ?? [];
  const canCreate = Boolean(model && unsupportedFeatures.length === 0 && transformIsFinite(transform));

  async function resetExistingSession() {
    const state = useQubro.getState();
    if (!state.session) return;
    const oldSession = state.session;
    if (state.hostToken) {
      try {
        await api.revokeSession(oldSession.id, state.hostToken);
        addActivity('session:ended', `Session ${oldSession.code} ended because the model changed`);
      } catch {
        setWarning(
          `The previous session ${oldSession.code} could not be revoked from this browser; it will stop accepting devices when it expires.`,
        );
      }
    }
    setSession(null, null);
  }

  const createWorkflow = useMutation({
    mutationFn: async () => {
      if (!model) throw new Error('Upload a GLB model before creating the workflow.');
      if (unsupportedFeatures.length > 0) {
        throw new Error(`This GLB uses unsupported features: ${unsupportedFeatures.join('; ')}`);
      }
      if (!transformIsFinite(transform)) {
        throw new Error('The selected processing operation contains an invalid numeric value.');
      }

      // Re-entering CREATE for the same model/session returns to the QR
      // stage instead of minting duplicate sessions. Workflow settings
      // remain editable until the first task exists.
      if (session && hostToken) {
        if (tasks.length > 0) return { session, existing: true, tab: model.transformedVertices ? 'results' : 'live' };
        const updated = await api.updateWorkflowConfig(session.id, workflowSettings, hostToken);
        setSession(updated, undefined, undefined, useQubro.getState().joinUrl);
        return { session: updated, existing: true, tab: 'pairing' };
      }

      const res = await api.createSession({
        resourceMode,
        modelName: model.name,
        vertexCount: model.stats.vertices,
        transform,
        minimumNodes: workflowSettings.minimumNodes,
        preparationSeconds: workflowSettings.preparationSeconds,
      });
      setSession(res.session, res.joinToken, res.hostToken, res.joinUrl);
      addActivity('session:created', `Session ${res.session.code} created for ${model.name}`);
      return { session: res.session, existing: false, tab: 'pairing' };
    },
    onSuccess: ({ session: created, tab }) => {
      setError(null);
      navigate(`/dashboard/session/${created.id}?tab=${tab}`);
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : (e as Error).message),
  });

  async function handleBuffer(name: string, sizeBytes: number, buffer: ArrayBuffer) {
    const uploadSeq = ++uploadSeqRef.current;
    setError(null);
    setWarning(null);
    setLoading(true);
    setUploadInfo({ name, sizeBytes, status: 'Validating GLB…' });
    const magicOk = isGlbMagic(buffer);
    setChecks((c) => ({ ...c, magic: magicOk ? 'pass' : 'fail', geometry: 'pending', supported: 'pending' }));
    try {
      const parsed = await parseGlb(buffer);
      if (uploadSeq !== uploadSeqRef.current) return;
      await resetExistingSession();
      const previous = useQubro.getState().model;
      if (previous) URL.revokeObjectURL(previous.objectUrl);
      const objectUrl = URL.createObjectURL(new Blob([buffer], { type: 'model/gltf-binary' }));
      setModel({
        name,
        sizeBytes,
        stats: parsed.stats,
        vertices: parsed.vertices,
        scene: parsed.scene,
        geometryLayout: parsed.geometryLayout,
        objectUrl,
        transformedVertices: null,
        comparison: null,
      });
      const unsupported = parsed.stats.unsupportedFeatures ?? [];
      const parsedNotices = parsed.stats.notices ?? [];
      setChecks({
        fileType: 'pass',
        size: 'pass',
        magic: 'pass',
        geometry: 'pass',
        supported: unsupported.length ? 'fail' : 'pass',
      });
      setUploadInfo({
        name,
        sizeBytes,
        status: unsupported.length
          ? 'Parsed · unsupported features must be resolved'
          : parsedNotices.length
            ? 'Validated · static pose baked, preview hidden'
            : 'Validated · held internally, preview hidden',
      });
      if (unsupported.length) {
        setError(`Unsupported GLB features detected: ${unsupported.join('; ')}`);
      }
    } catch (e) {
      if (uploadSeq !== uploadSeqRef.current) return;
      setChecks((c) => ({ ...c, geometry: 'fail', supported: 'pending' }));
      setUploadInfo({ name, sizeBytes, status: 'Validation failed' });
      setError(e instanceof GlbError ? e.message : `Failed to parse GLB: ${(e as Error).message}`);
    } finally {
      if (uploadSeq === uploadSeqRef.current) setLoading(false);
    }
  }

  async function handleFile(file: File) {
    const err = validateGlbFile(file);
    setUploadInfo({ name: file.name, sizeBytes: file.size, status: err ? 'Validation failed' : 'Reading file…' });
    setChecks({
      fileType: /\.glb$/i.test(file.name) ? 'pass' : 'fail',
      size: file.size <= 50 * 1024 * 1024 ? 'pass' : 'fail',
      magic: 'pending',
      geometry: 'pending',
      supported: 'pending',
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
    setChecks({ fileType: 'pass', size: 'pass', magic: 'pending', geometry: 'pending', supported: 'pending' });
    void handleBuffer('demo-triangle.glb', buf.byteLength, buf);
  }

  async function removeModel() {
    uploadSeqRef.current += 1;
    await resetExistingSession();
    const previous = useQubro.getState().model;
    if (previous) URL.revokeObjectURL(previous.objectUrl);
    setModel(null);
    setUploadInfo(null);
    setChecks(NO_CHECKS);
    setError(null);
  }

  const t = transform;
  const checkRows: Array<[string, CheckState]> = [
    ['File type .glb', checks.fileType],
    ['Size under 50 MB', checks.size],
    ['Valid glTF magic bytes', checks.magic],
    ['Parseable geometry', checks.geometry],
    ['Supported reconstruction subset', checks.supported],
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
    ['UNSUPPORTED', model ? (unsupportedFeatures.length ? `${unsupportedFeatures.length} feature(s)` : 'None detected') : '—'],
  ];

  return (
    <div className="flex flex-col gap-gutter-lg">
      <header className="flex flex-wrap items-end justify-between gap-gutter-md">
        <div className="flex flex-col gap-gutter-xs">
          <h1 className="font-display text-display-lg-mobile text-on-surface">GLB Workspace</h1>
          <p className="font-body text-body-md text-on-surface-variant">
            Upload a GLB, configure the distributed workflow, then CREATE a secure QR session. The model stays hidden until reconstruction.
          </p>
        </div>
        <MonoPill>{model ? `${model.name} · validated` : 'No model loaded'}</MonoPill>
      </header>

      <WorkflowStageRail current={model?.transformedVertices ? 5 : session ? 2 : 1} />

      {error && (
        <Alert tone="danger">
          {error}
          <span className="mt-gutter-xs block font-mono text-mono-sm text-on-surface-variant">
            Invalid or unsupported files are rejected before distributed processing — only supported binary .GLB geometry is accepted.
          </span>
        </Alert>
      )}
      {warning && <Alert tone="warning">{warning}</Alert>}
      {notices.length > 0 && (
        <Alert tone="info">
          {notices.join(' ')}
          <span className="mt-gutter-xs block font-mono text-mono-sm text-on-surface-variant">
            CREATE is enabled — the static pose is what connected nodes will process and what reconstruction will show.
          </span>
        </Alert>
      )}

      <div className="grid flex-1 grid-cols-1 gap-gutter-lg lg:grid-cols-12">
        <section className="flex flex-col gap-gutter-md lg:col-span-8">
          <div
            data-testid="model-hidden-waiting"
            className="flex min-h-[360px] flex-1 flex-col justify-between gap-gutter-md rounded-lg border border-outline-variant bg-surface-container p-gutter-lg"
          >
            <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
              <div className="flex min-w-0 items-center gap-gutter-sm">
                <SectionPill>Stage 1 · Upload</SectionPill>
                <span className="truncate font-mono text-mono-md text-on-surface">{uploadInfo?.name ?? 'No model loaded'}</span>
              </div>
              <MonoPill>{uploadInfo?.status ?? 'Waiting for GLB'}</MonoPill>
            </div>

            <div className="flex flex-1 flex-col items-center justify-center gap-gutter-md rounded-lg border border-dashed border-outline-variant bg-surface-container-low p-gutter-lg text-center">
              {model ? (
                <span
                  className="flex h-14 w-14 items-center justify-center"
                  role="status"
                  aria-label="Model loaded — waiting for distributed processing"
                  data-testid="model-held-loading"
                >
                  <Icon name="progress_activity" className="animate-spin text-[40px] text-on-surface-variant" />
                </span>
              ) : (
                <>
                  <span className="flex h-14 w-14 items-center justify-center rounded-lg border border-outline-variant bg-surface-container text-on-surface-variant">
                    <Icon name="upload_file" className="text-[28px]" />
                  </span>
                  <div className="flex max-w-xl flex-col gap-gutter-xs">
                    <p className="font-title text-title-md text-on-surface">Upload GLB file</p>
                    <p className="font-body text-body-sm text-on-surface-variant">
                      Upload a supported GLB to begin. QUBRO validates and stores the parsed scene internally without rendering an original-model preview.
                    </p>
                  </div>
                </>
              )}
              {uploadInfo && (
                <dl className="grid w-full max-w-xl grid-cols-1 gap-gutter-sm text-left sm:grid-cols-3">
                  {[
                    ['Filename', uploadInfo.name],
                    ['Size', formatBytes(uploadInfo.sizeBytes)],
                    ['Status', uploadInfo.status],
                  ].map(([label, value]) => (
                    <div key={label} className="rounded-lg border border-outline-variant bg-surface-container px-3 py-2.5">
                      <dt className="font-label text-label-sm uppercase text-on-surface-variant">{label}</dt>
                      <dd className="mt-1 break-words font-mono text-mono-sm text-on-surface">{value}</dd>
                    </div>
                  ))}
                </dl>
              )}
              {model && (
                <div className="flex flex-wrap justify-center gap-gutter-sm">
                  <Button variant="secondary" onClick={() => fileRef.current?.click()} disabled={loading}>
                    Replace model
                  </Button>
                  <Button variant="outline" onClick={() => void removeModel()} disabled={loading}>
                    Remove model
                  </Button>
                  {model.transformedVertices && session && (
                    <Button asChild>
                      <Link to={`/dashboard/session/${session.id}?tab=results`}>
                        <Icon name="view_in_ar" className="text-[18px]" /> Open interactive 3D viewer
                      </Link>
                    </Button>
                  )}
                </div>
              )}
            </div>

            <p className="font-body text-body-sm text-on-surface-variant">
              Supported subset: triangle meshes with VEC3 positions, including skinned and animated models — those are baked to their static pose for processing (animations are not played), and morph targets are baked at their default weights. Hierarchy, indexed/shared geometry, materials, textures, UVs, and normals are preserved during reconstruction. Non-triangle primitives, instanced meshes, Draco, and meshopt are detected and reported instead of being silently corrupted.
            </p>
          </div>

          <div
            role="button"
            tabIndex={loading ? -1 : 0}
            aria-disabled={loading}
            aria-label="Drop a GLB file here or browse files"
            onClick={() => { if (!loading) fileRef.current?.click(); }}
            onKeyDown={(e) => { if (!loading && (e.key === 'Enter' || e.key === ' ')) fileRef.current?.click(); }}
            onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              const f = e.dataTransfer.files?.[0];
              if (f && !loading) void handleFile(f);
            }}
            className={cn(
              'flex cursor-pointer flex-wrap items-center justify-between gap-gutter-md rounded-lg border border-dashed p-gutter-lg transition-colors duration-state-change',
              dragging ? 'border-primary bg-surface-container-low' : 'border-outline-variant bg-surface-container hover:border-outline',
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
              <span className="flex h-11 w-11 items-center justify-center rounded-lg bg-surface-container-low text-on-surface-variant">
                <Icon name={loading ? 'progress_activity' : 'upload_file'} className={cn('text-[22px]', loading && 'animate-spin')} />
              </span>
              <div>
                <p className="font-title text-title-sm text-on-surface">{loading ? 'Validating GLB…' : model ? 'Replace your 3D model' : 'Upload your 3D model'}</p>
                <p className="font-body text-body-sm text-on-surface-variant">Drop a GLB file here or browse files. Big, detailed models are recommended — Binary glTF 2.0, validated locally (up to 50 MB).</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-gutter-sm">
              <Button variant="secondary" disabled={loading} onClick={(e) => { e.stopPropagation(); fileRef.current?.click(); }}>
                Browse Files
              </Button>
              <Button variant="outline" disabled={loading} onClick={(e) => { e.stopPropagation(); loadDemoModel(); }}>
                Load demo triangle
              </Button>
            </div>
            {loading && <p className="w-full font-body text-body-sm text-on-surface-variant" role="status">Parsing locally — large models can take a few seconds.</p>}
          </div>
        </section>

        <aside className="flex flex-col justify-between gap-gutter-md rounded-lg border border-outline-variant bg-surface-container p-gutter-lg lg:col-span-4">
          <div className="flex flex-col gap-gutter-md">
            <SectionPill>Asset Telemetry</SectionPill>
            <div className="flex flex-col divide-y divide-outline-variant rounded-lg border border-outline-variant bg-surface-container-low px-3">
              {telemetry.map(([label, value]) => (
                <div key={label} className="flex justify-between gap-gutter-sm py-2">
                  <span className="font-label text-label-sm text-on-surface-variant">{label}</span>
                  <span className="font-mono text-mono-sm tabular-nums text-on-surface">{value}</span>
                </div>
              ))}
            </div>
            {unsupportedFeatures.length > 0 && (
              <Alert tone="danger">
                Unsupported features: {unsupportedFeatures.join('; ')}. CREATE is disabled so QUBRO does not corrupt this model.
              </Alert>
            )}
            {model?.comparison && (
              <Alert tone={model.comparison.withinTolerance ? 'info' : 'danger'}>
                Distributed vs local validation: max diff <span className="font-mono text-mono-sm">{model.comparison.maxDiff.toExponential(2)}</span> —{' '}
                {model.comparison.withinTolerance ? 'within 1e-5 tolerance ✓' : 'EXCEEDS tolerance — do not trust this run'}
              </Alert>
            )}

            <div className="flex flex-col gap-gutter-sm">
              <span className="font-label text-label-sm uppercase text-on-surface-variant">Processing Operation</span>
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
                        'flex items-center justify-between rounded-lg border px-3 py-2.5 transition-colors duration-state-change',
                        selected
                          ? 'border-primary bg-surface-container-low text-on-surface'
                          : 'border-outline-variant bg-surface-container text-on-surface hover:bg-surface-container-low',
                      )}
                    >
                      <span className="font-title text-title-sm">{op.label}</span>
                      {selected ? <Icon name="check_circle" className="text-[18px]" /> : <span aria-hidden className="h-4 w-4 rounded-full border border-outline-variant" />}
                    </button>
                  );
                })}
              </div>

              <div className="rounded-lg border border-outline-variant bg-surface-container-low p-gutter-md">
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
            <Button size="lg" className="w-full" onClick={() => createWorkflow.mutate()} disabled={!canCreate || createWorkflow.isPending || loading}>
              <Icon name="qr_code_2" className="text-[18px]" /> {createWorkflow.isPending ? 'Creating secure session...' : 'CREATE'}
            </Button>
            {!model && <p className="text-center font-body text-body-sm text-on-surface-variant">Upload a supported GLB model to create the QR workflow.</p>}
            {model && unsupportedFeatures.length > 0 && (
              <p className="text-center font-body text-body-sm text-on-surface-variant">Resolve the unsupported features above before CREATE.</p>
            )}
            {session && (
              <p className="text-center font-body text-body-sm text-on-surface-variant">
                Session {session.code} already exists for this model. CREATE returns to its QR/device stage.
              </p>
            )}
            <Link to="/dashboard" className="inline-flex items-center justify-center gap-gutter-xs font-label text-label-sm uppercase text-on-surface-variant transition-colors duration-state-change hover:text-on-surface">
              <Icon name="arrow_back" className="text-[14px]" /> Back to dashboard
            </Link>
          </div>
        </aside>
      </div>

      <section aria-label="Workflow configuration" className="rounded-lg border border-outline-variant bg-surface-container p-gutter-lg">
        <div className="mb-gutter-md flex flex-wrap items-start justify-between gap-gutter-sm">
          <div>
            <SectionPill>Workflow Configuration</SectionPill>
            <p className="mt-gutter-sm font-body text-body-sm text-on-surface-variant">
              These values are stored with the backend session when you click CREATE and can be adjusted before processing starts.
            </p>
          </div>
          <MonoPill>{workflowSettings.minimumNodes} node minimum · {workflowSettings.preparationSeconds}s preparation</MonoPill>
        </div>
        <WorkflowConfigControls
          value={workflowSettings}
          onChange={(value) => setWorkflowSettings(value)}
          disabled={tasks.length > 0}
        />
        {tasks.length > 0 && (
          <p className="mt-gutter-sm font-body text-body-sm text-on-surface-variant">
            Workflow configuration is locked for this session because distributed tasks already exist.
          </p>
        )}
      </section>

      <div className="grid grid-cols-1 gap-gutter-lg lg:grid-cols-2">
        <section aria-label="Validation checklist" className="rounded-lg border border-outline-variant bg-surface-container p-gutter-lg">
          <div className="flex items-center justify-between gap-gutter-sm">
            <SectionPill>Validation</SectionPill>
            <MonoPill>{model ? 'GLB Parsed' : 'Awaiting File'}</MonoPill>
          </div>
          <ul className="mt-gutter-md space-y-gutter-sm font-body text-body-md">
            {checkRows.map(([label, state]) => (
              <li key={label} className="flex items-center gap-gutter-sm">
                <Icon
                  name={state === 'pass' ? 'check_circle' : state === 'fail' ? 'cancel' : 'radio_button_unchecked'}
                  className={cn('text-[18px]', state === 'pending' && 'text-outline')}
                />
                <span className={state === 'pending' ? 'text-on-surface-variant' : undefined}>{label}</span>
                <span className="ml-auto font-mono text-mono-sm uppercase text-on-surface-variant">
                  {state === 'pass' ? 'Pass' : state === 'fail' ? 'Fail' : 'Pending'}
                </span>
              </li>
            ))}
          </ul>
        </section>

        <section aria-label="Scene graph" className="rounded-lg border border-outline-variant bg-surface-container p-gutter-lg">
          <SectionPill>Scene Graph{model ? ` · ${model.stats.hierarchy.length} Nodes` : ''}</SectionPill>
          <div className="mt-gutter-md max-h-40 overflow-auto rounded-lg border border-outline-variant bg-surface-container-low p-gutter-md font-mono text-mono-sm leading-relaxed text-on-surface-variant">
            {model
              ? model.stats.hierarchy.length
                ? model.stats.hierarchy.map((h, i) => <div key={i}>{h}</div>)
                : 'No named nodes in this GLB.'
              : 'Upload a GLB model to see its scene graph metadata.'}
          </div>
        </section>
      </div>
    </div>
  );
}
