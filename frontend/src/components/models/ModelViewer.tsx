import { Component, Suspense, lazy, useEffect, useMemo, type ReactNode } from 'react';
import * as THREE from 'three';
import { useLoader, useThree } from '@react-three/fiber';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const Canvas = lazy(() => import('@react-three/fiber').then((m) => ({ default: m.Canvas })));
const OrbitControls = lazy(() => import('@react-three/drei').then((m) => ({ default: m.OrbitControls })));
const Grid = lazy(() => import('@react-three/drei').then((m) => ({ default: m.Grid })));

function GltfModel({ url, wireframe, showBounds }: { url: string; wireframe?: boolean; showBounds?: boolean }) {
  const gltf = useLoader(GLTFLoader, url);
  useEffect(() => {
    gltf.scene.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh) {
        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of materials) {
          if ('wireframe' in m) (m as THREE.MeshStandardMaterial).wireframe = !!wireframe;
        }
      }
    });
  }, [gltf, wireframe]);
  const bounds = useMemo(() => new THREE.Box3().setFromObject(gltf.scene), [gltf]);
  return (
    <>
      <primitive object={gltf.scene} />
      <FitCamera object={gltf.scene} />
      {showBounds && !bounds.isEmpty() && <box3Helper args={[bounds, new THREE.Color('#18181B')]} />}
    </>
  );
}

function PointCloud({ vertices, color }: { vertices: Float32Array; color: string }) {
  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(vertices, 3));
    g.computeBoundingSphere();
    return g;
  }, [vertices]);
  useEffect(() => () => geo.dispose(), [geo]);
  const radius = geo.boundingSphere?.radius ?? 1;
  return (
    <points geometry={geo}>
      <pointsMaterial size={Math.max(radius / 180, 0.002)} color={color} />
    </points>
  );
}

function FitCamera({ object, vertices }: { object?: THREE.Object3D | null; vertices?: Float32Array | null }) {
  const camera = useThree((state) => state.camera);
  const controls = useThree((state) => state.controls) as { target?: THREE.Vector3; update?: () => void } | null;
  useEffect(() => {
    const box = new THREE.Box3();
    if (object) box.setFromObject(object);
    else if (vertices?.length) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(vertices, 3));
      geo.computeBoundingBox();
      if (geo.boundingBox) box.copy(geo.boundingBox);
      geo.dispose();
    }
    if (box.isEmpty()) return;
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const radius = Math.max(size.length() / 2, 0.001);
    const perspective = camera as THREE.PerspectiveCamera;
    const distance = radius / Math.sin(THREE.MathUtils.degToRad((perspective.fov ?? 50) / 2)) * 1.15;
    camera.position.set(center.x + distance * 0.65, center.y + distance * 0.45, center.z + distance * 0.75);
    camera.near = Math.max(distance / 1000, 0.001);
    camera.far = distance * 100;
    camera.lookAt(center);
    camera.updateProjectionMatrix();
    if (controls?.target) {
      controls.target.copy(center);
      controls.update?.();
    }
  }, [camera, controls, object, vertices]);
  return null;
}

class ViewerErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  render() {
    if (this.state.error) {
      return <div className="flex h-full items-center justify-center p-gutter-md text-center font-body text-body-sm text-on-surface-variant">3D preview could not render this model: {this.state.error.message}</div>;
    }
    return this.props.children;
  }
}

export interface ModelViewerProps {
  /** Object URL of the GLB to render. Omit for a points-only viewport. */
  url?: string;
  /** Transformed vertices rendered as a point-cloud overlay (after). */
  transformedVertices?: Float32Array | null;
  showTransformed?: boolean;
  /** Points-only mode: render exactly these vertices (before/after comparison). */
  vertices?: Float32Array | null;
  pointsColor?: string;
  wireframe?: boolean;
  showBounds?: boolean;
  height?: number;
}

/**
 * Interactive 3D preview (export viewport): R3F + Drei OrbitControls +
 * grid floor, wireframe/solid toggle, export zinc colours on a
 * light-grey viewport (surface-container-low).
 * Lazy-loaded so Three.js never lands in the landing/dashboard bundles.
 */
export function ModelViewer({
  url,
  transformedVertices,
  showTransformed,
  vertices,
  pointsColor = '#18181B',
  wireframe,
  showBounds,
  height = 420,
}: ModelViewerProps) {
  return (
    <div style={{ height }} className="w-full overflow-hidden rounded-lg border border-outline-variant bg-surface-container-low">
      <ViewerErrorBoundary>
      <Suspense fallback={<div className="flex h-full items-center justify-center font-body text-body-sm text-on-surface-variant">Loading 3D viewer…</div>}>
        <Canvas camera={{ position: [2.5, 2, 3], fov: 50 }}>
          <ambientLight intensity={0.7} />
          <directionalLight position={[5, 5, 5]} intensity={1.2} />
          {url && <GltfModel url={url} wireframe={wireframe} showBounds={showBounds} />}
          {vertices && <><PointCloud vertices={vertices} color={pointsColor} /><FitCamera vertices={vertices} /></>}
          {showTransformed && transformedVertices && <PointCloud vertices={transformedVertices} color="#18181B" />}
          <Grid
            position={[0, -1.01, 0]}
            args={[10, 10]}
            cellColor="#E4E4E7"
            sectionColor="#D4D4D8"
            fadeDistance={14}
            infiniteGrid
          />
          <OrbitControls makeDefault />
        </Canvas>
      </Suspense>
      </ViewerErrorBoundary>
    </div>
  );
}
