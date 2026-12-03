'use client';

import React, { Component, Suspense, useEffect, useMemo, useState } from 'react';
import * as THREE from 'three';
import { useGLTF } from '@react-three/drei';

let availableGlbsPromise: Promise<Set<string>> | null = null;
let cachedAvailableGlbs: Set<string> | null = null;

function getAvailableGlbs(): Promise<Set<string>> {
  if (cachedAvailableGlbs) return Promise.resolve(cachedAvailableGlbs);
  if (!availableGlbsPromise) {
    availableGlbsPromise = fetch('/api/flower-models', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : { available: [] }))
      .then((data: { available?: string[] }) => {
        cachedAvailableGlbs = new Set(Array.isArray(data?.available) ? data.available : []);
        return cachedAvailableGlbs;
      })
      .catch(() => {
        cachedAvailableGlbs = new Set();
        return cachedAvailableGlbs;
      });
  }
  return availableGlbsPromise;
}

interface GlbFlowerMeshProps {
  glbPath: string;
  petalMaterial: THREE.Material;
  foliageMaterial: THREE.Material;
  castShadow: boolean;
}

/**
 * Ensures any GLB mesh has the custom attributes (`aPetalUv`, `aPetalSeed`, `color`)
 * required by `createPetalMaterial` and `createBotanicalFoliageMaterial`.
 */
function ensureBotanicalAttributes(geo: THREE.BufferGeometry, isPetal: boolean, seedValue: number) {
  const pos = geo.attributes.position as THREE.BufferAttribute | undefined;
  if (!pos) return;
  const count = pos.count;

  if (!geo.attributes.color) {
    const colors = new Float32Array(count * 3);
    colors.fill(1);
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  }

  if (isPetal) {
    if (!geo.attributes.aPetalUv) {
      const uv = geo.attributes.uv as THREE.BufferAttribute | undefined;
      const pUv = new Float32Array(count * 2);
      for (let i = 0; i < count; i++) {
        pUv[i * 2] = uv ? uv.getX(i) : 0.5;
        pUv[i * 2 + 1] = uv ? uv.getY(i) : 0.5;
      }
      geo.setAttribute('aPetalUv', new THREE.BufferAttribute(pUv, 2));
    }
    if (!geo.attributes.aPetalSeed) {
      const pSeed = new Float32Array(count);
      pSeed.fill(seedValue);
      geo.setAttribute('aPetalSeed', new THREE.BufferAttribute(pSeed, 1));
    }
  }
}

function GlbFlowerInner({ glbPath, petalMaterial, foliageMaterial, castShadow }: GlbFlowerMeshProps) {
  const gltf = useGLTF(glbPath);

  const clonedScene = useMemo(() => {
    const root = gltf.scene.clone(true);
    let meshIndex = 0;

    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      const name = (obj.name || '').toLowerCase();
      const isFoliage = /stem|leaf|leaves|sepal|bract|calyx|receptacle|foliage|thorn|pedicel/.test(name);
      const isPetal = !isFoliage;

      const geo = obj.geometry.clone();
      ensureBotanicalAttributes(geo, isPetal, ((meshIndex * 0.37) % 1));
      obj.geometry = geo;
      obj.material = isPetal ? petalMaterial : foliageMaterial;
      obj.castShadow = castShadow;
      obj.receiveShadow = true;
      meshIndex++;
    });

    return root;
  }, [gltf.scene, petalMaterial, foliageMaterial, castShadow]);

  return <primitive object={clonedScene} />;
}

interface ErrorBoundaryProps {
  fallback: React.ReactNode;
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

class GlbErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return this.props.fallback;
    }
    return this.props.children;
  }
}

export interface HybridFlowerModelProps {
  glbPath?: string;
  petalGeometry: THREE.BufferGeometry;
  foliageGeometry: THREE.BufferGeometry;
  petalMaterial: THREE.Material;
  foliageMaterial: THREE.Material;
  castShadow: boolean;
}

/**
 * Renders an AI-generated GLB model when `glbPath` is provided and loads cleanly,
 * automatically falling back to the high-detail procedural LOD-0 geometry otherwise.
 */
export function HybridFlowerModel({
  glbPath,
  petalGeometry,
  foliageGeometry,
  petalMaterial,
  foliageMaterial,
  castShadow,
}: HybridFlowerModelProps) {
  const [isAvailable, setIsAvailable] = useState<boolean>(() =>
    Boolean(glbPath && cachedAvailableGlbs?.has(glbPath)),
  );

  useEffect(() => {
    if (!glbPath) {
      setIsAvailable(false);
      return;
    }
    if (cachedAvailableGlbs) {
      setIsAvailable(cachedAvailableGlbs.has(glbPath));
      return;
    }
    let cancelled = false;
    getAvailableGlbs().then((set) => {
      if (!cancelled) {
        setIsAvailable(set.has(glbPath));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [glbPath]);

  const proceduralFallback = (
    <>
      <mesh
        geometry={petalGeometry}
        material={petalMaterial}
        castShadow={castShadow}
        receiveShadow
      />
      <mesh
        geometry={foliageGeometry}
        material={foliageMaterial}
        castShadow={castShadow}
        receiveShadow
      />
    </>
  );

  if (!glbPath || !isAvailable) {
    return proceduralFallback;
  }

  return (
    <GlbErrorBoundary fallback={proceduralFallback}>
      <Suspense fallback={proceduralFallback}>
        <GlbFlowerInner
          glbPath={glbPath}
          petalMaterial={petalMaterial}
          foliageMaterial={foliageMaterial}
          castShadow={castShadow}
        />
      </Suspense>
    </GlbErrorBoundary>
  );
}
