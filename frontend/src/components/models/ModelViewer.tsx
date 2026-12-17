import { Suspense, lazy, useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useLoader } from '@react-three/fiber';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const Canvas = lazy(() => import('@react-three/fiber').then((m) => ({ default: m.Canvas })));
const OrbitControls = lazy(() => import('@react-three/drei').then((m) => ({ default: m.OrbitControls })));
const Grid = lazy(() => import('@react-three/drei').then((m) => ({ default: m.Grid })));

function GltfModel({ url, wireframe }: { url: string; wireframe?: boolean }) {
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
  return <primitive object={gltf.scene} />;
}

function PointCloud({ vertices, color }: { vertices: Float32Array; color: string }) {
  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(vertices, 3));
    return g;
  }, [vertices]);
  useEffect(() => () => geo.dispose(), [geo]);
  return (
    <points geometry={geo}>
      <pointsMaterial size={0.02} color={color} />
    </points>
  );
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
  height?: number;
}

/**
 * Interactive 3D preview (binding-03 viewport): R3F + Drei OrbitControls +
 * grid floor, wireframe/solid toggle, binding monochrome colours.
 * Lazy-loaded so Three.js never lands in the landing/dashboard bundles.
 */
export function ModelViewer({
  url,
  transformedVertices,
  showTransformed,
  vertices,
  pointsColor = '#EEEEEE',
  wireframe,
  height = 420,
}: ModelViewerProps) {
  return (
    <div style={{ height }} className="w-full overflow-hidden rounded-md border-2 border-secondary-border bg-main-bg">
      <Suspense fallback={<div className="flex h-full items-center justify-center font-body text-body-sm text-secondary-text">Loading 3D viewer…</div>}>
        <Canvas camera={{ position: [2.5, 2, 3], fov: 50 }}>
          <ambientLight intensity={0.7} />
          <directionalLight position={[5, 5, 5]} intensity={1.2} />
          {url && <GltfModel url={url} wireframe={wireframe} />}
          {vertices && <PointCloud vertices={vertices} color={pointsColor} />}
          {showTransformed && transformedVertices && <PointCloud vertices={transformedVertices} color="#EEEEEE" />}
          <Grid
            position={[0, -1.01, 0]}
            args={[10, 10]}
            cellColor="#383838"
            sectionColor="#686868"
            fadeDistance={14}
            infiniteGrid
          />
          <OrbitControls makeDefault />
        </Canvas>
      </Suspense>
    </div>
  );
}
