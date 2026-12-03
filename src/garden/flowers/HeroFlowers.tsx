'use client';

import { useEffect, useMemo } from 'react';
import { FlowerSpeciesId } from './types';
import { ALL_SPECIES_IDS, FLOWER_SPECIES } from './species';
import { createBotanicalFoliageMaterial, createPetalMaterial } from './petalMaterial';
import { HybridFlowerModel } from './GlbFlowerModel';
import { getTerrainHeight } from '../environment/terrainMath';
import { useGardenStore } from '@/stores/useGardenStore';

export interface HeroFlowerPlacement {
  id: string;
  species: FlowerSpeciesId;
  x: number;
  z: number;
  yaw: number;
  scale: number;
}

export const HERO_PLACEMENTS: HeroFlowerPlacement[] = [
  { id: 'hero-rose-1', species: 'rose', x: -1.15, z: 2.65, yaw: 0.35, scale: 1.0 },
  { id: 'hero-tulip-1', species: 'tulip', x: 1.35, z: 2.35, yaw: -0.45, scale: 1.05 },
  { id: 'hero-lavender-1', species: 'lavender', x: -1.65, z: 1.25, yaw: 0.8, scale: 1.0 },
  { id: 'hero-lily-1', species: 'lily', x: 1.6, z: 0.85, yaw: -0.6, scale: 1.0 },
  { id: 'hero-daisy-1', species: 'daisy', x: -1.3, z: -1.45, yaw: 0.25, scale: 1.05 },
  { id: 'hero-sunflower-1', species: 'sunflower', x: 1.85, z: -1.85, yaw: -0.35, scale: 0.96 },
  { id: 'hero-bluebell-1', species: 'bluebell', x: -0.95, z: 3.85, yaw: -0.4, scale: 1.05 },
  { id: 'hero-rose-2', species: 'rose', x: 1.2, z: -3.2, yaw: 2.1, scale: 0.95 },
  { id: 'hero-tulip-2', species: 'tulip', x: -1.8, z: -2.9, yaw: 1.2, scale: 0.98 },
];

export function HeroFlowers() {
  const activeTier = useGardenStore((s) => s.activeTier);
  const castShadows = activeTier !== 'low';
  const enableDew = activeTier !== 'low';

  // Build shared LOD-0 geometry & materials once per species
  const speciesAssets = useMemo(() => {
    const map = {} as Record<
      FlowerSpeciesId,
      {
        petals: ReturnType<typeof FLOWER_SPECIES.rose.buildGeometry>['petals'];
        foliage: ReturnType<typeof FLOWER_SPECIES.rose.buildGeometry>['foliage'];
        petalMat: ReturnType<typeof createPetalMaterial>['material'];
        foliageMat: ReturnType<typeof createBotanicalFoliageMaterial>;
      }
    >;

    for (const id of ALL_SPECIES_IDS) {
      const def = FLOWER_SPECIES[id];
      const geo = def.buildGeometry(0);
      const petalHandle = createPetalMaterial(def.palette, def.height, `hero-${id}`, enableDew);
      const foliageMat = createBotanicalFoliageMaterial(def.height, `hero-${id}`, enableDew);
      map[id] = {
        petals: geo.petals,
        foliage: geo.foliage,
        petalMat: petalHandle.material,
        foliageMat,
      };
    }
    return map;
  }, [enableDew]);

  useEffect(() => {
    return () => {
      for (const id of ALL_SPECIES_IDS) {
        const a = speciesAssets[id];
        a.petals.dispose();
        a.foliage.dispose();
        a.petalMat.dispose();
        a.foliageMat.dispose();
      }
    };
  }, [speciesAssets]);

  return (
    <group name="hero-flowers">
      {HERO_PLACEMENTS.map((p) => {
        const def = FLOWER_SPECIES[p.species];
        const assets = speciesAssets[p.species];
        const y = getTerrainHeight(p.x, p.z);

        return (
          <group
            key={p.id}
            name={p.id}
            position={[p.x, y, p.z]}
            rotation={[0, p.yaw, 0]}
            scale={p.scale}
          >
            <HybridFlowerModel
              glbPath={def.glbPath}
              petalGeometry={assets.petals}
              foliageGeometry={assets.foliage}
              petalMaterial={assets.petalMat}
              foliageMaterial={assets.foliageMat}
              castShadow={castShadows}
            />
            <mesh position={def.collider.offset} visible={false} name={`${p.id}-collider`}>
              <sphereGeometry args={[def.collider.radius, 8, 8]} />
              <meshBasicMaterial transparent opacity={0} />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}
