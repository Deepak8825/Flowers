'use client';

import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useGardenStore } from '@/stores/useGardenStore';
import { TIER_BUDGETS } from '@/systems/qualityTier';
import { createRng, fbm2D } from '@/utils/noise';
import { getTerrainHeight } from './terrainMath';
import { getPathClearance } from '../gardenLayout';
import { globalWindUniforms } from '../shaders/windUniforms';
import { createLeafBlade, mergeFlowerParts, MergePart } from '../flowers/geometryHelpers';
import { HERO_PLACEMENTS } from '../flowers/HeroFlowers';

function isNearHero(x: number, z: number, minRadius: number): boolean {
  const r2 = minRadius * minRadius;
  for (const h of HERO_PLACEMENTS) {
    const dx = x - h.x;
    const dz = z - h.z;
    if (dx * dx + dz * dz < r2) return true;
  }
  return false;
}

/**
 * Genuine 3D radial fern rosette with arching serrated/pinnate-profile fronds.
 */
function buildFernRosetteGeometry(frondCount: number, segs: number): THREE.BufferGeometry {
  const parts: MergePart[] = [];
  const baseCol = new THREE.Color('#162c19');
  const tipCol = new THREE.Color('#2d542d');

  for (let i = 0; i < frondCount; i++) {
    const yaw = (i / frondCount) * Math.PI * 2 + (i % 2) * 0.18;
    const isInner = i % 2 === 1;
    const len = isInner ? 0.34 : 0.44;
    const width = isInner ? 0.085 : 0.105;

    const frond = createLeafBlade(len, width, segs, 0.009, baseCol, tipCol);
    // Arch frond outward from crown
    frond.rotateX(isInner ? -0.78 : -0.46);
    frond.rotateY(yaw);
    frond.translate(0, 0.02, 0);
    parts.push({ geo: frond });
  }

  return mergeFlowerParts(parts, false);
}

/**
 * Small 3D wildflower groundcover: branching slender stems + basal leaves + 3 five-petal star blossoms.
 */
function buildWildflowerGeometry(segs: number): {
  foliage: THREE.BufferGeometry;
  blossoms: THREE.BufferGeometry;
} {
  const foliageParts: MergePart[] = [];
  const blossomParts: MergePart[] = [];
  const leafBase = new THREE.Color('#1b331e');
  const leafTip = new THREE.Color('#2c4b2e');

  // 3 small basal leaves
  for (let l = 0; l < 3; l++) {
    const yaw = (l / 3) * Math.PI * 2 + 0.4;
    const leaf = createLeafBlade(0.055, 0.018, 3, 0, leafBase, leafTip);
    leaf.rotateX(-0.35);
    leaf.rotateY(yaw);
    foliageParts.push({ geo: leaf });
  }

  // 3 slender flower stalks with tiny 5-petal star blossoms
  for (let s = 0; s < 3; s++) {
    const yaw = (s / 3) * Math.PI * 2 + 0.2;
    const h = 0.095 + (s % 2) * 0.032;
    const spread = 0.028;
    const topX = Math.sin(yaw) * spread;
    const topZ = Math.cos(yaw) * spread;

    const stem = new THREE.CylinderGeometry(0.0012, 0.0018, h, 4);
    stem.translate(topX * 0.5, h * 0.5, topZ * 0.5);
    const pos = stem.attributes.position as THREE.BufferAttribute;
    const cols = new Float32Array(pos.count * 3);
    for (let k = 0; k < pos.count; k++) {
      cols[k * 3] = 0.16;
      cols[k * 3 + 1] = 0.28;
      cols[k * 3 + 2] = 0.16;
    }
    stem.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    foliageParts.push({ geo: stem });

    // 5-petal star blossom
    for (let p = 0; p < 5; p++) {
      const pYaw = (p / 5) * Math.PI * 2 + s * 0.5;
      const petal = createLeafBlade(0.016, 0.0085, segs, 0, new THREE.Color('#d8dce8'), new THREE.Color('#ffffff'));
      petal.rotateX(0.28);
      petal.rotateY(pYaw);
      petal.translate(topX, h, topZ);
      blossomParts.push({ geo: petal });
    }
  }

  return {
    foliage: mergeFlowerParts(foliageParts, false),
    blossoms: mergeFlowerParts(blossomParts, false),
  };
}

/**
 * Small multi-lobed leafy shrublet mound for borders and tree bases.
 */
function buildShrubletGeometry(detail: number): THREE.BufferGeometry {
  const parts: MergePart[] = [];
  const offsets: Array<[number, number, number, number]> = [
    [0, 0.12, 0, 0.19],
    [0.11, 0.09, 0.06, 0.14],
    [-0.1, 0.08, 0.07, 0.15],
    [0.04, 0.09, -0.11, 0.14],
    [-0.08, 0.07, -0.08, 0.13],
  ];

  offsets.forEach(([ox, oy, oz, rad], idx) => {
    const geo = new THREE.IcosahedronGeometry(rad, detail);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const cols = new Float32Array(pos.count * 3);
    const v = new THREE.Vector3();

    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      const n = fbm2D(v.x * 4.2 + idx * 3.1, v.z * 4.2 - v.y * 2.5, 2, 2.0, 0.5, 51 + idx);
      v.multiplyScalar(0.8 + n * 0.42);
      if (v.y < 0) v.y *= 0.6;
      pos.setXYZ(i, v.x + ox, v.y + oy, v.z + oz);

      const shade = 0.72 + Math.max(0, v.y / rad) * 0.35;
      cols[i * 3] = 0.12 * shade;
      cols[i * 3 + 1] = 0.22 * shade;
      cols[i * 3 + 2] = 0.14 * shade;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    geo.computeVertexNormals();
    parts.push({ geo });
  });

  return mergeFlowerParts(parts, false);
}

/**
 * Flattened organic moss cushion hugging the terrain.
 */
function buildMossCushionGeometry(detail: number): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(0.14, Math.max(2, detail));
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const cols = new Float32Array(pos.count * 3);
  const v = new THREE.Vector3();

  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const n = fbm2D(v.x * 7.0 + 2.1, v.z * 7.0 - 1.7, 3, 2.0, 0.5, 83);
    v.x *= 1.1 + n * 0.45;
    v.z *= 1.0 + n * 0.45;
    v.y = v.y > 0 ? v.y * (0.14 + n * 0.14) : v.y * 0.04;
    pos.setXYZ(i, v.x, v.y, v.z);

    const t = THREE.MathUtils.clamp(v.y / 0.035, 0, 1);
    cols[i * 3] = THREE.MathUtils.lerp(0.04, 0.09, t);
    cols[i * 3 + 1] = THREE.MathUtils.lerp(0.09, 0.18, t);
    cols[i * 3 + 2] = THREE.MathUtils.lerp(0.05, 0.09, t);
  }

  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  geo.computeVertexNormals();
  return geo;
}

function createUnderstoryMaterial(swayAmp: number, roughness = 0.84): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    roughness,
    metalness: 0.02,
    side: THREE.DoubleSide,
    vertexColors: true,
  });

  if (swayAmp > 0) {
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = globalWindUniforms.uTime;
      shader.uniforms.uWindStrength = globalWindUniforms.uWindStrength;
      shader.uniforms.uWindDir = globalWindUniforms.uWindDir;
      shader.uniforms.uGust = globalWindUniforms.uGust;
      shader.uniforms.uSwayAmp = { value: swayAmp };

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform float uTime;
          uniform float uWindStrength;
          uniform vec2 uWindDir;
          uniform float uGust;
          uniform float uSwayAmp;`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          vec4 instW = vec4(0.0, 0.0, 0.0, 1.0);
          #ifdef USE_INSTANCING
            instW = instanceMatrix * instW;
          #endif
          float phase = instW.x * 0.65 + instW.z * 0.52;
          float wave = sin(uTime * 1.35 + phase) * (0.65 + 0.55 * uGust);
          float hWeight = clamp(position.y * 2.4, 0.0, 1.0);
          float disp = wave * hWeight * uWindStrength * uSwayAmp;
          transformed.x += uWindDir.x * disp;
          transformed.z += uWindDir.y * disp;`,
        );
    };
    mat.customProgramCacheKey = () => `understory-wind-${swayAmp.toFixed(3)}`;
  }

  return mat;
}

const WILDFLOWER_TINTS = [
  new THREE.Color('#eef2ff'), // moonlit white
  new THREE.Color('#b6a6f5'), // soft lavender-violet
  new THREE.Color('#f2d675'), // warm buttercup
  new THREE.Color('#f0c2d8'), // pale wild rose
];

export function UnderstoryVegetation() {
  const activeTier = useGardenStore((s) => s.activeTier);
  const budget = TIER_BUDGETS[activeTier];
  const castShadows = activeTier === 'high';

  const fernMat = useMemo(() => createUnderstoryMaterial(0.032, 0.8), []);
  const wildflowerMat = useMemo(() => createUnderstoryMaterial(0.028, 0.72), []);
  const shrubMat = useMemo(() => createUnderstoryMaterial(0.015, 0.88), []);
  const mossMat = useMemo(() => createUnderstoryMaterial(0.0, 0.94), []);

  const assets = useMemo(() => {
    const rng = createRng(9412);
    const dummy = new THREE.Object3D();
    const col = new THREE.Color();

    // 1. Ferns (outer beds, tree bases, shaded borders)
    const fernGeo = buildFernRosetteGeometry(activeTier === 'low' ? 5 : 7, activeTier === 'low' ? 3 : 5);
    const fernMesh = new THREE.InstancedMesh(fernGeo, fernMat, budget.fernCount);
    fernMesh.castShadow = castShadows;
    fernMesh.receiveShadow = true;

    let placed = 0;
    let attempts = 0;
    while (placed < budget.fernCount && attempts < budget.fernCount * 10) {
      attempts++;
      const angle = rng() * Math.PI * 2;
      const r = 4.4 + Math.pow(rng(), 0.72) * 5.8;
      const x = Math.cos(angle) * r;
      const z = Math.sin(angle) * r;
      if (getPathClearance(x, z) < 0.32 || isNearHero(x, z, 0.45)) continue;

      const shadeMask = fbm2D(x * 0.45 + 9.1, z * 0.45 - 3.3, 2, 2.0, 0.5, 601);
      if (rng() > 0.35 + shadeMask * 0.65) continue;

      dummy.position.set(x, getTerrainHeight(x, z) - 0.01, z);
      dummy.rotation.set((rng() - 0.5) * 0.1, rng() * Math.PI * 2, (rng() - 0.5) * 0.1);
      dummy.scale.setScalar(0.75 + rng() * 0.65);
      dummy.updateMatrix();
      fernMesh.setMatrixAt(placed, dummy.matrix);
      const t = 0.8 + rng() * 0.35;
      col.setRGB(t, t, t);
      fernMesh.setColorAt(placed, col);
      placed++;
    }
    fernMesh.count = placed;
    fernMesh.instanceMatrix.needsUpdate = true;
    if (fernMesh.instanceColor) fernMesh.instanceColor.needsUpdate = true;

    // 2. Wildflowers (small flowering groundcover filling gaps)
    const wfGeos = buildWildflowerGeometry(activeTier === 'low' ? 2 : 3);
    const wfFoliageMesh = new THREE.InstancedMesh(wfGeos.foliage, wildflowerMat, budget.wildflowerCount);
    const wfBlossomMesh = new THREE.InstancedMesh(wfGeos.blossoms, wildflowerMat, budget.wildflowerCount);
    wfFoliageMesh.receiveShadow = true;
    wfBlossomMesh.receiveShadow = true;

    placed = 0;
    attempts = 0;
    while (placed < budget.wildflowerCount && attempts < budget.wildflowerCount * 10) {
      attempts++;
      const angle = rng() * Math.PI * 2;
      const r = 0.35 + Math.sqrt(rng()) * 9.2;
      const x = Math.cos(angle) * r;
      const z = Math.sin(angle) * r;
      if (getPathClearance(x, z) < 0.12 || isNearHero(x, z, 0.28)) continue;

      const patch = fbm2D(x * 0.5 + 14.2, z * 0.5 + 5.7, 2, 2.0, 0.5, 709);
      if (rng() > 0.32 + patch * 0.68) continue;

      dummy.position.set(x, getTerrainHeight(x, z) - 0.008, z);
      dummy.rotation.set((rng() - 0.5) * 0.12, rng() * Math.PI * 2, (rng() - 0.5) * 0.12);
      dummy.scale.setScalar(0.72 + rng() * 0.58);
      dummy.updateMatrix();
      wfFoliageMesh.setMatrixAt(placed, dummy.matrix);
      wfBlossomMesh.setMatrixAt(placed, dummy.matrix);

      const fTint = 0.82 + rng() * 0.34;
      col.setRGB(fTint, fTint, fTint);
      wfFoliageMesh.setColorAt(placed, col);

      const bCol = WILDFLOWER_TINTS[Math.floor(rng() * WILDFLOWER_TINTS.length)]
        .clone()
        .multiplyScalar(0.85 + rng() * 0.25);
      wfBlossomMesh.setColorAt(placed, bCol);
      placed++;
    }
    wfFoliageMesh.count = placed;
    wfBlossomMesh.count = placed;
    wfFoliageMesh.instanceMatrix.needsUpdate = true;
    wfBlossomMesh.instanceMatrix.needsUpdate = true;
    if (wfFoliageMesh.instanceColor) wfFoliageMesh.instanceColor.needsUpdate = true;
    if (wfBlossomMesh.instanceColor) wfBlossomMesh.instanceColor.needsUpdate = true;

    // 3. Small leafy shrublets (garden borders & tree bases)
    const shrubGeo = buildShrubletGeometry(activeTier === 'low' ? 1 : 2);
    const shrubMesh = new THREE.InstancedMesh(shrubGeo, shrubMat, budget.shrubletCount);
    shrubMesh.castShadow = castShadows;
    shrubMesh.receiveShadow = true;

    placed = 0;
    attempts = 0;
    while (placed < budget.shrubletCount && attempts < budget.shrubletCount * 10) {
      attempts++;
      const angle = rng() * Math.PI * 2;
      const r = 5.6 + rng() * 4.8;
      const x = Math.cos(angle) * r;
      const z = Math.sin(angle) * r;
      if (getPathClearance(x, z) < 0.55 || isNearHero(x, z, 0.6)) continue;

      dummy.position.set(x, getTerrainHeight(x, z) - 0.02, z);
      dummy.rotation.set(0, rng() * Math.PI * 2, 0);
      dummy.scale.set(0.8 + rng() * 0.7, 0.75 + rng() * 0.6, 0.8 + rng() * 0.7);
      dummy.updateMatrix();
      shrubMesh.setMatrixAt(placed, dummy.matrix);
      const sTint = 0.8 + rng() * 0.35;
      col.setRGB(sTint, sTint, sTint);
      shrubMesh.setColorAt(placed, col);
      placed++;
    }
    shrubMesh.count = placed;
    shrubMesh.instanceMatrix.needsUpdate = true;
    if (shrubMesh.instanceColor) shrubMesh.instanceColor.needsUpdate = true;

    // 4. Natural moss patches (path borders, shaded ground, tree bases)
    const mossGeo = buildMossCushionGeometry(activeTier === 'low' ? 1 : 2);
    const mossMesh = new THREE.InstancedMesh(mossGeo, mossMat, budget.mossCount);
    mossMesh.receiveShadow = true;

    placed = 0;
    attempts = 0;
    while (placed < budget.mossCount && attempts < budget.mossCount * 10) {
      attempts++;
      const angle = rng() * Math.PI * 2;
      const r = 1.8 + Math.sqrt(rng()) * 8.4;
      const x = Math.cos(angle) * r;
      const z = Math.sin(angle) * r;
      if (getPathClearance(x, z) < 0.04) continue;

      const damp = fbm2D(x * 0.42 - 6.3, z * 0.42 + 8.1, 2, 2.0, 0.5, 811);
      if (rng() > 0.3 + damp * 0.7) continue;

      dummy.position.set(x, getTerrainHeight(x, z) - 0.005, z);
      dummy.rotation.set(0, rng() * Math.PI * 2, 0);
      dummy.scale.set(0.75 + rng() * 1.15, 0.8 + rng() * 0.6, 0.75 + rng() * 1.15);
      dummy.updateMatrix();
      mossMesh.setMatrixAt(placed, dummy.matrix);
      const mTint = 0.78 + rng() * 0.38;
      col.setRGB(mTint, mTint, mTint);
      mossMesh.setColorAt(placed, col);
      placed++;
    }
    mossMesh.count = placed;
    mossMesh.instanceMatrix.needsUpdate = true;
    if (mossMesh.instanceColor) mossMesh.instanceColor.needsUpdate = true;

    return {
      fernGeo,
      wfFoliageGeo: wfGeos.foliage,
      wfBlossomGeo: wfGeos.blossoms,
      shrubGeo,
      mossGeo,
      fernMesh,
      wfFoliageMesh,
      wfBlossomMesh,
      shrubMesh,
      mossMesh,
    };
  }, [
    activeTier,
    budget.fernCount,
    budget.wildflowerCount,
    budget.shrubletCount,
    budget.mossCount,
    castShadows,
    fernMat,
    wildflowerMat,
    shrubMat,
    mossMat,
  ]);

  useEffect(() => {
    return () => {
      assets.fernGeo.dispose();
      assets.wfFoliageGeo.dispose();
      assets.wfBlossomGeo.dispose();
      assets.shrubGeo.dispose();
      assets.mossGeo.dispose();
      assets.fernMesh.dispose();
      assets.wfFoliageMesh.dispose();
      assets.wfBlossomMesh.dispose();
      assets.shrubMesh.dispose();
      assets.mossMesh.dispose();
    };
  }, [assets]);

  useEffect(() => {
    return () => {
      fernMat.dispose();
      wildflowerMat.dispose();
      shrubMat.dispose();
      mossMat.dispose();
    };
  }, [fernMat, wildflowerMat, shrubMat, mossMat]);

  return (
    <group name="understory-vegetation">
      <primitive object={assets.fernMesh} />
      <primitive object={assets.wfFoliageMesh} />
      <primitive object={assets.wfBlossomMesh} />
      <primitive object={assets.shrubMesh} />
      <primitive object={assets.mossMesh} />
    </group>
  );
}
