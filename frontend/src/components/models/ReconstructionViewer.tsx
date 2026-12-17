import {
  Component,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import * as THREE from 'three';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import type { TransformDescriptor } from '@qubro/shared';
import type { GeometryLayoutEntry } from '../../utils/glb';
import {
  DEFAULT_MODEL_TRANSFORM,
  disposeReconstructedScene,
  reconstructScene,
  revealClipThresholdY,
  transformedBounds,
  type ModelTransform,
  type ReconstructedScene,
} from '../../lib/reconstructionScene';

export type { ModelTransform };
export type RevealPhase = 'revealing' | 'transitioning' | 'interactive';

export interface ReconstructionViewerProps {
  /** Original parsed GLB scene (never mutated; cloned internally). */
  scene: THREE.Object3D;
  geometryLayout: GeometryLayoutEntry[];
  /** Distributed world-space transformed vertices, layout order. */
  transformedVertices: Float32Array;
  /** Descriptor the nodes executed; used for correct normal rotation. */
  transform?: TransformDescriptor | null;
  /** Live user transform applied to the model group (SPEC-V5 §2). */
  modelTransform?: ModelTransform;
  /** Change this to replay the top-to-bottom reveal for a new result. */
  revealKey?: string | number;
  /** Called once per revealKey when reveal + camera transition finish and interaction unlocks. */
  onRevealComplete?: () => void;
  revealDurationMs?: number;
  height?: number;
}

const TRANSITION_MS = 900;

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

interface Framing {
  center: THREE.Vector3;
  distance: number;
  minY: number;
  maxY: number;
}

/** Front (2D-style) framing for the model under its current transform. */
function computeFraming(
  bounds: THREE.Box3,
  modelTransform: ModelTransform,
  fovDeg: number,
  aspect: number,
): Framing {
  const world = transformedBounds(bounds, modelTransform);
  const center = world.getCenter(new THREE.Vector3());
  const size = world.getSize(new THREE.Vector3());
  const halfFovTan = Math.tan(THREE.MathUtils.degToRad(fovDeg) / 2);
  const fitHeight = size.y / 2 / halfFovTan;
  const fitWidth = size.x / 2 / (halfFovTan * Math.max(aspect, 0.1));
  const distance = Math.max(fitHeight, fitWidth, 0.001) * 1.12 + size.z / 2;
  return { center, distance, minY: world.min.y, maxY: world.max.y };
}

function CameraRig({
  built,
  phase,
  plane,
  modelTransformRef,
  revealDurationMs,
  onRevealDone,
  onTransitionDone,
}: {
  built: ReconstructedScene;
  phase: RevealPhase;
  plane: THREE.Plane;
  modelTransformRef: React.RefObject<ModelTransform>;
  revealDurationMs: number;
  onRevealDone: () => void;
  onTransitionDone: () => void;
}) {
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const revealElapsed = useRef(0);
  const transitionElapsed = useRef(0);
  const transitionFrom = useRef<THREE.Vector3 | null>(null);

  // Reset clocks on phase entry (render-time adjustment would also work;
  // the first useFrame after a phase change sees the reset values).
  useEffect(() => {
    if (phase === 'revealing') revealElapsed.current = 0;
    if (phase === 'transitioning') {
      transitionElapsed.current = 0;
      transitionFrom.current = null;
    }
  }, [phase]);

  useFrame((_, rawDelta) => {
    if (phase === 'interactive') return;
    const delta = Math.min(rawDelta, 0.1);
    const perspective = camera as THREE.PerspectiveCamera;
    const framing = computeFraming(
      built.bounds,
      modelTransformRef.current,
      perspective.fov ?? 45,
      size.height > 0 ? size.width / size.height : 1,
    );
    camera.near = Math.max(framing.distance / 1000, 0.001);
    camera.far = framing.distance * 100 + framing.maxY - framing.minY;
    camera.updateProjectionMatrix();

    if (phase === 'revealing') {
      // Controlled front 2D-style camera: straight down -Z at the model
      // centre, refit every frame so live transform edits stay framed.
      camera.position.set(
        framing.center.x,
        framing.center.y,
        framing.center.z + framing.distance,
      );
      camera.lookAt(framing.center);
      revealElapsed.current += delta * 1000;
      const raw = Math.min(1, revealElapsed.current / Math.max(revealDurationMs, 1));
      const progress = easeInOutCubic(raw);
      // The actual geometry is revealed by the clipping plane sweeping
      // from the top of the model to the bottom — no image/DOM slide.
      plane.constant = -revealClipThresholdY(framing.minY, framing.maxY, progress);
      if (raw >= 1) onRevealDone();
      return;
    }

    // Transitioning: keep the plane fully open and glide the camera from
    // the front view to an angled orbit start. Same scene, no reload.
    plane.constant = -revealClipThresholdY(framing.minY, framing.maxY, 1);
    if (!transitionFrom.current) transitionFrom.current = camera.position.clone();
    transitionElapsed.current += delta * 1000;
    const raw = Math.min(1, transitionElapsed.current / TRANSITION_MS);
    const angled = framing.center
      .clone()
      .add(
        new THREE.Vector3(0.62, 0.42, 0.78)
          .normalize()
          .multiplyScalar(framing.distance),
      );
    camera.position.lerpVectors(
      transitionFrom.current,
      angled,
      easeInOutCubic(raw),
    );
    camera.lookAt(framing.center);
    if (raw >= 1) onTransitionDone();
  });
  return null;
}

class ViewerErrorBoundary extends Component<
  { children: ReactNode },
  { error: Error | null }
> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    if (this.state.error) {
      return (
        <div
          role="alert"
          className="flex h-full items-center justify-center p-gutter-md text-center font-body text-body-sm text-on-surface-variant"
        >
          Reconstruction viewer could not render this model: {this.state.error.message}
        </div>
      );
    }
    return this.props.children;
  }
}

/**
 * Reconstruction viewer (SPEC-V5 §1 steps 5–6): the cloned GLB scene with
 * distributed vertices written back is revealed top-to-bottom with a
 * Three.js clipping plane from a controlled front camera, then the
 * camera glides to an angled view and orbit/zoom/pan unlock — all on
 * the same scene object, with no model reload. `modelTransform` is
 * applied through the group's Object3D scale/rotation/position, so the
 * transformation controls move the actual geometry.
 */
export function ReconstructionViewer({
  scene,
  geometryLayout,
  transformedVertices,
  transform,
  modelTransform = DEFAULT_MODEL_TRANSFORM,
  revealKey = 'default',
  onRevealComplete,
  revealDurationMs = 2600,
  height = 420,
}: ReconstructionViewerProps) {
  const [phase, setPhase] = useState<RevealPhase>('revealing');
  const [lastRevealKey, setLastRevealKey] = useState(revealKey);
  const completedForKey = useRef<string | number | null>(null);
  const onRevealCompleteRef = useRef(onRevealComplete);
  onRevealCompleteRef.current = onRevealComplete;
  const modelTransformRef = useRef(modelTransform);
  modelTransformRef.current = modelTransform;
  const controlsRef = useRef<{ target: THREE.Vector3; update: () => void } | null>(null);

  // Replay the reveal when the parent signals a new result.
  if (lastRevealKey !== revealKey) {
    setLastRevealKey(revealKey);
    setPhase('revealing');
    completedForKey.current = null;
  }

  // Rebuild only when the geometry inputs actually change — a fresh
  // descriptor object with identical values must not reload the model.
  const transformKey = transform ? JSON.stringify(transform) : '';
  const built = useMemo((): { ok: ReconstructedScene } | { error: Error } => {
    try {
      return {
        ok: reconstructScene(scene, geometryLayout, transformedVertices, transform),
      };
    } catch (e) {
      return { error: e as Error };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene, geometryLayout, transformedVertices, transformKey]);

  useEffect(() => {
    if (!('ok' in built)) return;
    const { scene: cloned } = built.ok;
    return () => disposeReconstructedScene(cloned);
  }, [built]);

  const plane = useMemo(() => new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), []);

  // Attach the reveal plane to the cloned materials while revealing /
  // transitioning; remove it for the interactive phase so clipping can
  // never slice the model while the user orbits.
  useEffect(() => {
    if (!('ok' in built)) return;
    built.ok.scene.traverse((obj) => {
      const drawable = obj as THREE.Mesh;
      const materials = Array.isArray(drawable.material)
        ? drawable.material
        : drawable.material
          ? [drawable.material]
          : [];
      for (const m of materials) {
        m.clippingPlanes = phase === 'interactive' ? null : [plane];
        m.clipShadows = true;
        m.needsUpdate = true;
      }
    });
  }, [built, phase, plane]);

  // Orbit around the reconstructed model's centre, not the origin.
  // Set once when interaction unlocks; later transform edits move the
  // model relative to that target instead of dragging the camera.
  useEffect(() => {
    if (phase !== 'interactive' || !('ok' in built) || !controlsRef.current) return;
    const center = transformedBounds(built.ok.bounds, modelTransformRef.current)
      .getCenter(new THREE.Vector3());
    controlsRef.current.target.copy(center);
    controlsRef.current.update();
  }, [phase, built]);

  // Honour reduced-motion: skip straight to the interactive model.
  useEffect(() => {
    if (
      phase === 'revealing' &&
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      if (completedForKey.current !== revealKey) {
        completedForKey.current = revealKey;
        onRevealCompleteRef.current?.();
      }
      setPhase('interactive');
    }
  }, [phase, revealKey]);

  if ('error' in built) {
    return (
      <div
        data-testid="reconstruction-viewer"
        data-reveal-state="error"
        style={{ height }}
        className="flex w-full items-center justify-center overflow-hidden rounded-lg border border-outline-variant bg-surface-container-low p-gutter-md text-center"
      >
        <p role="alert" className="font-body text-body-sm text-on-surface">
          Could not reconstruct this model: {built.error.message}
        </p>
      </div>
    );
  }

  const statusText =
    phase === 'revealing'
      ? 'Reconstructing model…'
      : phase === 'transitioning'
        ? 'Reconstruction complete'
        : 'Reconstructed model — drag to orbit, scroll to zoom';

  return (
    <div
      data-testid="reconstruction-viewer"
      data-reveal-state={phase}
      style={{ height }}
      className="relative w-full overflow-hidden rounded-lg border border-outline-variant bg-surface-container-low"
    >
      <ViewerErrorBoundary>
        <Canvas
          camera={{ position: [0, 0, 5], fov: 45 }}
          gl={{ localClippingEnabled: true }}
          onCreated={({ gl }) => {
            gl.localClippingEnabled = true;
          }}
        >
          <ambientLight intensity={0.7} />
          <directionalLight position={[5, 5, 5]} intensity={1.2} />
          <group
            scale={[modelTransform.scale.x, modelTransform.scale.y, modelTransform.scale.z]}
            rotation={[
              THREE.MathUtils.degToRad(modelTransform.rotation.x),
              THREE.MathUtils.degToRad(modelTransform.rotation.y),
              THREE.MathUtils.degToRad(modelTransform.rotation.z),
            ]}
            position={[
              modelTransform.position.x,
              modelTransform.position.y,
              modelTransform.position.z,
            ]}
          >
            <primitive object={built.ok.scene} />
          </group>
          <CameraRig
            built={built.ok}
            phase={phase}
            plane={plane}
            modelTransformRef={modelTransformRef}
            revealDurationMs={revealDurationMs}
            onRevealDone={() => setPhase('transitioning')}
            onTransitionDone={() => {
              if (completedForKey.current !== revealKey) {
                completedForKey.current = revealKey;
                onRevealCompleteRef.current?.();
              }
              setPhase('interactive');
            }}
          />
          <OrbitControls
            ref={controlsRef as never}
            makeDefault
            enabled={phase === 'interactive'}
            enableRotate={phase === 'interactive'}
            enableZoom={phase === 'interactive'}
            enablePan={phase === 'interactive'}
          />
        </Canvas>
      </ViewerErrorBoundary>
      <span
        aria-live="polite"
        className="absolute left-3 top-3 rounded-full border border-outline-variant bg-surface-container px-2.5 py-1 font-label text-label-sm text-on-surface"
      >
        {statusText}
      </span>
    </div>
  );
}
