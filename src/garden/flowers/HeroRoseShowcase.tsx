'use client';

import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { ROSE_SPECIES } from './species/rose';
import { createBotanicalFoliageMaterial, createPetalMaterial } from './petalMaterial';
import { getTerrainHeight } from '../environment/terrainMath';
import { useGardenStore } from '@/stores/useGardenStore';

export const HERO_ROSE_XZ: [number, number] = [-1.15, 2.65];

export function HeroRoseShowcase() {
  const activeTier = useGardenStore((s) => s.activeTier);
  const castShadows = activeTier !== 'low';

  const position = useMemo<[number, number, number]>(() => {
    const [x, z] = HERO_ROSE_XZ;
    return [x, getTerrainHeight(x, z), z];
  }, []);

  const geometryParts = useMemo(() => ROSE_SPECIES.buildGeometry(0), []);

  const petalHandle = useMemo(
    () => createPetalMaterial(ROSE_SPECIES.palette, ROSE_SPECIES.height, ROSE_SPECIES.id),
    [],
  );

  const foliageMaterial = useMemo(
    () => createBotanicalFoliageMaterial(ROSE_SPECIES.height, ROSE_SPECIES.id),
    [],
  );

  useEffect(() => {
    return () => {
      geometryParts.petals.dispose();
      geometryParts.foliage.dispose();
      petalHandle.material.dispose();
      foliageMaterial.dispose();
    };
  }, [geometryParts, petalHandle, foliageMaterial]);

  return (
    <group name="hero-rose" position={position} rotation={[0, 0.35, 0]}>
      <mesh
        geometry={geometryParts.petals}
        material={petalHandle.material}
        castShadow={castShadows}
        receiveShadow
      />
      <mesh
        geometry={geometryParts.foliage}
        material={foliageMaterial}
        castShadow={castShadows}
        receiveShadow
      />

      {/* Simplified proxy collider for raycast interaction (Milestone 8) */}
      <mesh position={ROSE_SPECIES.collider.offset} visible={false} name="rose-collider">
        <sphereGeometry args={[ROSE_SPECIES.collider.radius, 10, 10]} />
        <meshBasicMaterial transparent opacity={0} />
      </mesh>
    </group>
  );
}
