'use client';

import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useGardenStore } from '@/stores/useGardenStore';
import { TIER_BUDGETS } from '@/systems/qualityTier';
import { createRng, fbm2D } from '@/utils/noise';
import { getTerrainHeight } from '../environment/terrainMath';
import { getPathClearance } from '../gardenLayout';
import { ALL_SPECIES_IDS, FLOWER_SPECIES } from './species';
import { FlowerLodLevel, FlowerSpeciesId } from './types';
import { createBotanicalFoliageMaterial, createPetalMaterial } from './petalMaterial';
import { HERO_PLACEMENTS } from './HeroFlowers';

interface DriftAnchor {
  species: FlowerSpeciesId;
  x: number;
  z: number;
  spread: number;
  weight: number;
}

/**
 * Overlapping botanical drift anchors — soft Gaussian falloff + FBM domain warp
 * lets species intermix naturally at bed edges rather than forming isolated patches.
 */
const DRIFT_ANCHORS: DriftAnchor[] = [
  { species: 'rose', x: -3.4, z: 3.1, spread: 2.9, weight: 1.1 },
  { species: 'rose', x: 2.8, z: -4.2, spread: 2.8, weight: 0.95 },
  { species: 'tulip', x: 3.3, z: 2.9, spread: 2.8, weight: 1.05 },
  { species: 'tulip', x: -3.2, z: -2.4, spread: 2.6, weight: 0.95 },
  { species: 'lavender', x: -4.4, z: 0.5, spread: 3.2, weight: 1.25 },
  { species: 'lavender', x: 3.8, z: 5.1, spread: 3.0, weight: 1.15 },
  { species: 'lavender', x: -1.6, z: -6.4, spread: 3.1, weight: 1.05 },
  { species: 'lily', x: 3.9, z: -0.5, spread: 2.8, weight: 1.0 },
  { species: 'lily', x: -5.4, z: 4.8, spread: 2.9, weight: 0.9 },
  { species: 'daisy', x: -3.1, z: -4.1, spread: 3.1, weight: 1.2 },
  { species: 'daisy', x: 2.4, z: 1.6, spread: 2.7, weight: 1.05 },
  { species: 'daisy', x: 5.6, z: -2.2, spread: 2.9, weight: 1.0 },
  { species: 'sunflower', x: 5.4, z: -5.1, spread: 3.1, weight: 1.1 },
  { species: 'sunflower', x: -6.2, z: -4.8, spread: 3.0, weight: 0.95 },
  { species: 'bluebell', x: -2.4, z: 5.6, spread: 3.1, weight: 1.2 },
  { species: 'bluebell', x: 3.4, z: -6.0, spread: 3.0, weight: 1.15 },
  { species: 'bluebell', x: -5.8, z: -1.4, spread: 2.8, weight: 0.95 },
  // Central bed drifts so the middle of the garden is richly planted around the path
  { species: 'rose', x: -1.35, z: 0.65, spread: 1.9, weight: 1.1 },
  { species: 'tulip', x: 1.45, z: -0.55, spread: 1.9, weight: 1.1 },
  { species: 'lavender', x: -1.25, z: -1.1, spread: 2.0, weight: 1.15 },
  { species: 'daisy', x: 1.2, z: 1.1, spread: 2.0, weight: 1.15 },
  { species: 'bluebell', x: 0.95, z: -1.8, spread: 1.8, weight: 1.0 },
];

function pickSpeciesAt(x: number, z: number, rng: () => number): FlowerSpeciesId {
  // Domain-warp coordinates slightly so drift boundaries meander organically
  const wx = x + (fbm2D(x * 0.35 + 11, z * 0.35 - 3, 2, 2.0, 0.5, 71) - 0.5) * 1.8;
  const wz = z + (fbm2D(x * 0.35 - 5, z * 0.35 + 17, 2, 2.0, 0.5, 97) - 0.5) * 1.8;

  const scores: Record<FlowerSpeciesId, number> = {
    rose: 0.06,
    tulip: 0.06,
    lavender: 0.08,
    lily: 0.05,
    daisy: 0.09,
    sunflower: 0.04,
    bluebell: 0.08,
  };

  for (const a of DRIFT_ANCHORS) {
    const d2 = (wx - a.x) * (wx - a.x) + (wz - a.z) * (wz - a.z);
    scores[a.species] += a.weight * Math.exp(-d2 / (2 * a.spread * a.spread));
  }

  let total = 0;
  for (const id of ALL_SPECIES_IDS) total += scores[id];

  let r = rng() * total;
  for (const id of ALL_SPECIES_IDS) {
    r -= scores[id];
    if (r <= 0) return id;
  }
  return 'daisy';
}

export function BackgroundFlowers() {
  const activeTier = useGardenStore((s) => s.activeTier);
  const budget = TIER_BUDGETS[activeTier];
  const lod: FlowerLodLevel = activeTier === 'low' ? 2 : 1;

  const speciesBatches = useMemo(() => {
    const rng = createRng(5581);
    const placementsBySpecies: Record<
      FlowerSpeciesId,
      Array<{ x: number; y: number; z: number; yaw: number; tiltX: number; tiltZ: number; scale: number; tint: number }>
    > = {
      rose: [],
      tulip: [],
      lavender: [],
      lily: [],
      daisy: [],
      sunflower: [],
      bluebell: [],
    };

    const totalTarget = budget.bgFlowerCount;
    let placed = 0;
    let attempts = 0;

    while (placed < totalTarget && attempts < totalTarget * 10) {
      attempts++;
      // Fill from center (0.35m) out to garden borders (9.5m)
      const angle = rng() * Math.PI * 2;
      const u = rng();
      const radius = 0.35 + Math.pow(u, 0.85) * 9.15;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;

      if (getPathClearance(x, z) < 0.24) continue;

      // Preserve clear inspection space around every hero flower
      let nearHero = false;
      for (const h of HERO_PLACEMENTS) {
        if ((x - h.x) * (x - h.x) + (z - h.z) * (z - h.z) < 0.38 * 0.38) {
          nearHero = true;
          break;
        }
      }
      if (nearHero) continue;

      // Multi-octave organic bed density mask + border & center abundance
      const bedNoise = fbm2D(x * 0.38 + 3.2, z * 0.38 - 6.1, 3, 2.0, 0.5, 221);
      const zoneBoost = radius > 5.2 || radius < 2.8 ? 0.22 : 0.04;
      if (rng() > 0.28 + bedNoise * 0.7 + zoneBoost) continue;

      const species = pickSpeciesAt(x, z, rng);
      // Growth-stage variation: young compact buds to tall mature blooms
      const growthRoll = rng();
      const scale =
        growthRoll < 0.22
          ? 0.58 + rng() * 0.2
          : growthRoll > 0.82
            ? 1.06 + rng() * 0.24
            : 0.78 + rng() * 0.28;

      placementsBySpecies[species].push({
        x,
        y: getTerrainHeight(x, z) - 0.012,
        z,
        yaw: rng() * Math.PI * 2,
        tiltX: (rng() - 0.5) * 0.14,
        tiltZ: (rng() - 0.5) * 0.14,
        scale,
        tint: 0.78 + rng() * 0.4,
      });
      placed++;
    }

    const dummy = new THREE.Object3D();
    const col = new THREE.Color();

    return ALL_SPECIES_IDS.map((id) => {
      const def = FLOWER_SPECIES[id];
      const list = placementsBySpecies[id];
      const geo = def.buildGeometry(lod);
      const petalMat = createPetalMaterial(def.palette, def.height, `bg-${id}`).material;
      const foliageMat = createBotanicalFoliageMaterial(def.height, `bg-${id}`);

      const count = Math.max(1, list.length);
      const petalMesh = new THREE.InstancedMesh(geo.petals, petalMat, count);
      const foliageMesh = new THREE.InstancedMesh(geo.foliage, foliageMat, count);

      petalMesh.count = list.length;
      foliageMesh.count = list.length;
      petalMesh.receiveShadow = true;
      foliageMesh.receiveShadow = true;
      petalMesh.castShadow = false;
      foliageMesh.castShadow = false;

      list.forEach((p, i) => {
        dummy.position.set(p.x, p.y, p.z);
        dummy.rotation.set(p.tiltX, p.yaw, p.tiltZ);
        dummy.scale.setScalar(p.scale);
        dummy.updateMatrix();
        petalMesh.setMatrixAt(i, dummy.matrix);
        foliageMesh.setMatrixAt(i, dummy.matrix);

        col.setRGB(p.tint, p.tint, p.tint);
        petalMesh.setColorAt(i, col);
        foliageMesh.setColorAt(i, col);
      });

      petalMesh.instanceMatrix.needsUpdate = true;
      foliageMesh.instanceMatrix.needsUpdate = true;
      if (petalMesh.instanceColor) petalMesh.instanceColor.needsUpdate = true;
      if (foliageMesh.instanceColor) foliageMesh.instanceColor.needsUpdate = true;

      return { id, geo, petalMat, foliageMat, petalMesh, foliageMesh };
    });
  }, [budget.bgFlowerCount, lod]);

  useEffect(() => {
    return () => {
      speciesBatches.forEach((b) => {
        b.geo.petals.dispose();
        b.geo.foliage.dispose();
        b.petalMat.dispose();
        b.foliageMat.dispose();
        b.petalMesh.dispose();
        b.foliageMesh.dispose();
      });
    };
  }, [speciesBatches]);

  return (
    <group name="background-flowers">
      {speciesBatches.map((b) => (
        <group key={b.id}>
          <primitive object={b.petalMesh} />
          <primitive object={b.foliageMesh} />
        </group>
      ))}
    </group>
  );
}
