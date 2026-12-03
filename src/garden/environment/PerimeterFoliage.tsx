'use client';

import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useGardenStore } from '@/stores/useGardenStore';
import { createRng, fbm2D } from '@/utils/noise';
import { getTerrainHeight, MOON_DIRECTION } from './terrainMath';
import { getPathCenterX } from '../gardenLayout';
import { globalWindUniforms } from '../shaders/windUniforms';

function createOrganicFoliageClusterGeo(radius: number, detail: number, seed: number): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(radius, detail);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();

  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const n = fbm2D(v.x * 2.1 + seed, v.z * 2.1 - v.y * 1.4, 3, 2.0, 0.5, seed);
    const disp = 0.78 + n * 0.44;
    v.multiplyScalar(disp);
    // Slightly flatten bottom so hedges/shrubs sit naturally in soil
    if (v.y < 0) v.y *= 0.68;
    pos.setXYZ(i, v.x, v.y, v.z);
  }

  geo.computeVertexNormals();
  return geo;
}

function createTreeTrunkGeo(): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(0.11, 0.24, 3.6, 8, 5);
  geo.translate(0, 1.8, 0);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const t = y / 3.6;
    const x = pos.getX(i) + Math.sin(t * 2.4) * 0.08;
    const z = pos.getZ(i) + Math.cos(t * 1.9) * 0.06;
    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

function createFoliageMaterial(swayAmp: number): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    roughness: 0.86,
    metalness: 0.02,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = globalWindUniforms.uTime;
    shader.uniforms.uWindStrength = globalWindUniforms.uWindStrength;
    shader.uniforms.uWindDir = globalWindUniforms.uWindDir;
    shader.uniforms.uSwayAmp = { value: swayAmp };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uTime;
        uniform float uWindStrength;
        uniform vec2 uWindDir;
        uniform float uSwayAmp;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec4 instW = vec4(0.0, 0.0, 0.0, 1.0);
        #ifdef USE_INSTANCING
          instW = instanceMatrix * instW;
        #endif
        float hMask = smoothstep(-0.2, 1.2, position.y);
        float phase = instW.x * 0.45 + instW.z * 0.37;
        float sway = sin(uTime * 1.15 + phase) * 0.65 + sin(uTime * 2.3 + phase * 1.7) * 0.35;
        float disp = sway * hMask * uWindStrength * uSwayAmp;
        transformed.x += uWindDir.x * disp;
        transformed.z += uWindDir.y * disp;`,
      );
  };

  mat.customProgramCacheKey = () => `perimeter-foliage-${swayAmp.toFixed(2)}`;
  return mat;
}

const FOLIAGE_PALETTE = [
  new THREE.Color('#101c16'), // deep laurel
  new THREE.Color('#14241a'), // dark yew
  new THREE.Color('#182a1e'), // moonlit evergreen
  new THREE.Color('#131f1b'), // cool boxwood
];

export function PerimeterFoliage() {
  const activeTier = useGardenStore((s) => s.activeTier);
  const castShadows = activeTier !== 'low';
  const detail = activeTier === 'low' ? 1 : 2;

  const hedgeMat = useMemo(() => createFoliageMaterial(0.035), []);
  const canopyMat = useMemo(() => createFoliageMaterial(0.09), []);
  const barkMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#1b1714',
        roughness: 0.94,
        metalness: 0.02,
      }),
    [],
  );

  const { hedgeGeo, shrubGeo, canopyGeo, trunkGeo, hedgeMesh, shrubMesh, canopyMesh, trunkMesh } = useMemo(() => {
    const rng = createRng(8821);
    const dummy = new THREE.Object3D();

    // 1. Perimeter Hedges (organic layered clumps around r = 9.9 .. 11.1)
    const hGeo = createOrganicFoliageClusterGeo(0.75, detail, 12);
    const hedgeTransforms: Array<{ pos: THREE.Vector3; scale: THREE.Vector3; rotY: number; col: THREE.Color }> = [];
    const hedgeSteps = activeTier === 'low' ? 42 : 68;

    for (let i = 0; i < hedgeSteps; i++) {
      const baseAngle = (i / hedgeSteps) * Math.PI * 2;
      const r = 10.1 + (rng() - 0.5) * 0.95;
      const x = Math.cos(baseAngle) * r;
      const z = Math.sin(baseAngle) * r;

      // Keep south garden entrance (z > 8.5) open around the path
      if (z > 7.5 && Math.abs(x - getPathCenterX(z)) < 1.75) continue;

      const y = getTerrainHeight(x, z) + 0.35;
      const col = FOLIAGE_PALETTE[Math.floor(rng() * FOLIAGE_PALETTE.length)]
        .clone()
        .multiplyScalar(0.85 + rng() * 0.3);

      hedgeTransforms.push({
        pos: new THREE.Vector3(x, y, z),
        scale: new THREE.Vector3(1.15 + rng() * 0.55, 0.85 + rng() * 0.45, 1.05 + rng() * 0.5),
        rotY: rng() * Math.PI * 2,
        col,
      });
    }

    const hMesh = new THREE.InstancedMesh(hGeo, hedgeMat, hedgeTransforms.length);
    hMesh.castShadow = castShadows;
    hMesh.receiveShadow = true;
    hedgeTransforms.forEach((t, i) => {
      dummy.position.copy(t.pos);
      dummy.rotation.set(0, t.rotY, 0);
      dummy.scale.copy(t.scale);
      dummy.updateMatrix();
      hMesh.setMatrixAt(i, dummy.matrix);
      hMesh.setColorAt(i, t.col);
    });
    hMesh.instanceMatrix.needsUpdate = true;
    if (hMesh.instanceColor) hMesh.instanceColor.needsUpdate = true;

    // 2. Inner Border Shrubs
    const sGeo = createOrganicFoliageClusterGeo(0.55, detail, 47);
    const shrubCount = activeTier === 'low' ? 18 : 30;
    const sMesh = new THREE.InstancedMesh(sGeo, hedgeMat, shrubCount);
    sMesh.castShadow = castShadows;
    sMesh.receiveShadow = true;

    for (let i = 0; i < shrubCount; i++) {
      const angle = (i / shrubCount) * Math.PI * 2 + (rng() - 0.5) * 0.18;
      const r = 8.4 + rng() * 1.6;
      const x = Math.cos(angle) * r;
      const z = Math.sin(angle) * r;
      if (z > 6.5 && Math.abs(x - getPathCenterX(z)) < 1.9) {
        dummy.scale.setScalar(0.001);
        dummy.position.set(x, -10, z);
        dummy.updateMatrix();
        sMesh.setMatrixAt(i, dummy.matrix);
        sMesh.setColorAt(i, FOLIAGE_PALETTE[0]);
        continue;
      }
      const y = getTerrainHeight(x, z) + 0.25;
      const sc = 0.75 + rng() * 0.75;
      dummy.position.set(x, y, z);
      dummy.rotation.set((rng() - 0.5) * 0.15, rng() * Math.PI * 2, (rng() - 0.5) * 0.15);
      dummy.scale.set(sc * (1 + rng() * 0.25), sc * (0.85 + rng() * 0.3), sc * (1 + rng() * 0.25));
      dummy.updateMatrix();
      sMesh.setMatrixAt(i, dummy.matrix);
      const col = FOLIAGE_PALETTE[Math.floor(rng() * FOLIAGE_PALETTE.length)]
        .clone()
        .multiplyScalar(0.9 + rng() * 0.3);
      sMesh.setColorAt(i, col);
    }
    sMesh.instanceMatrix.needsUpdate = true;
    if (sMesh.instanceColor) sMesh.instanceColor.needsUpdate = true;

    // 3. Silhouette Trees (avoiding direct moon azimuth so moon stays framed)
    const tGeo = createTreeTrunkGeo();
    const cGeo = createOrganicFoliageClusterGeo(1.45, detail, 91);
    const moonAzimuth = Math.atan2(MOON_DIRECTION.z, MOON_DIRECTION.x);

    const treePositions: Array<{ x: number; y: number; z: number; scale: number; yaw: number }> = [];
    const targetTrees = activeTier === 'low' ? 8 : 12;
    for (let i = 0; i < 24 && treePositions.length < targetTrees; i++) {
      const angle = (i / 24) * Math.PI * 2 + (rng() - 0.5) * 0.15;
      // Leave a viewing window toward the moon azimuth
      let dAngle = Math.abs(Math.atan2(Math.sin(angle - moonAzimuth), Math.cos(angle - moonAzimuth)));
      if (dAngle < 0.42) continue;
      // Leave south path entrance open
      const zTest = Math.sin(angle) * 12;
      const xTest = Math.cos(angle) * 12;
      if (zTest > 9 && Math.abs(xTest) < 2.5) continue;

      const r = 11.4 + rng() * 2.4;
      const x = Math.cos(angle) * r;
      const z = Math.sin(angle) * r;
      const y = getTerrainHeight(x, z) - 0.1;
      treePositions.push({ x, y, z, scale: 0.95 + rng() * 0.55, yaw: rng() * Math.PI * 2 });
    }

    const tMesh = new THREE.InstancedMesh(tGeo, barkMat, treePositions.length);
    tMesh.castShadow = castShadows;
    tMesh.receiveShadow = true;

    const puffsPerTree = 3;
    const cMesh = new THREE.InstancedMesh(cGeo, canopyMat, treePositions.length * puffsPerTree);
    cMesh.castShadow = castShadows;
    cMesh.receiveShadow = true;

    treePositions.forEach((tr, ti) => {
      dummy.position.set(tr.x, tr.y, tr.z);
      dummy.rotation.set((rng() - 0.5) * 0.06, tr.yaw, (rng() - 0.5) * 0.06);
      dummy.scale.set(tr.scale, tr.scale * (0.95 + rng() * 0.25), tr.scale);
      dummy.updateMatrix();
      tMesh.setMatrixAt(ti, dummy.matrix);

      for (let p = 0; p < puffsPerTree; p++) {
        const idx = ti * puffsPerTree + p;
        const offAngle = p * ((Math.PI * 2) / puffsPerTree) + tr.yaw;
        const offR = p === 0 ? 0.15 : 0.75 * tr.scale;
        const py = tr.y + (p === 0 ? 3.9 : 3.25 + p * 0.25) * tr.scale;
        dummy.position.set(tr.x + Math.cos(offAngle) * offR, py, tr.z + Math.sin(offAngle) * offR);
        dummy.rotation.set(rng() * 0.3, rng() * Math.PI * 2, rng() * 0.3);
        const cs = tr.scale * (p === 0 ? 1.15 : 0.92);
        dummy.scale.set(cs * 1.15, cs * 0.85, cs * 1.1);
        dummy.updateMatrix();
        cMesh.setMatrixAt(idx, dummy.matrix);

        const col = FOLIAGE_PALETTE[Math.floor(rng() * FOLIAGE_PALETTE.length)]
          .clone()
          .multiplyScalar(0.72 + rng() * 0.25);
        cMesh.setColorAt(idx, col);
      }
    });

    tMesh.instanceMatrix.needsUpdate = true;
    cMesh.instanceMatrix.needsUpdate = true;
    if (cMesh.instanceColor) cMesh.instanceColor.needsUpdate = true;

    return {
      hedgeGeo: hGeo,
      shrubGeo: sGeo,
      canopyGeo: cGeo,
      trunkGeo: tGeo,
      hedgeMesh: hMesh,
      shrubMesh: sMesh,
      canopyMesh: cMesh,
      trunkMesh: tMesh,
    };
  }, [activeTier, castShadows, detail, hedgeMat, canopyMat, barkMat]);

  useEffect(() => {
    return () => {
      hedgeGeo.dispose();
      shrubGeo.dispose();
      canopyGeo.dispose();
      trunkGeo.dispose();
      hedgeMesh.dispose();
      shrubMesh.dispose();
      canopyMesh.dispose();
      trunkMesh.dispose();
    };
  }, [hedgeGeo, shrubGeo, canopyGeo, trunkGeo, hedgeMesh, shrubMesh, canopyMesh, trunkMesh]);

  useEffect(() => {
    return () => {
      hedgeMat.dispose();
      canopyMat.dispose();
      barkMat.dispose();
    };
  }, [hedgeMat, canopyMat, barkMat]);

  return (
    <group name="perimeter-foliage">
      <primitive object={hedgeMesh} />
      <primitive object={shrubMesh} />
      <primitive object={trunkMesh} />
      <primitive object={canopyMesh} />
    </group>
  );
}
