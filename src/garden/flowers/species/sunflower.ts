import * as THREE from 'three';
import { FlowerLodLevel, FlowerSpeciesDefinition } from '../types';
import {
  createBractGeometry,
  createLeafBlade,
  createTaperedStem,
  mergeFlowerParts,
  MergePart,
  solidifyPetalGeometry,
} from '../geometryHelpers';
import { createRng } from '@/utils/noise';

function buildSunflowerRay(
  width: number,
  length: number,
  yaw: number,
  pitch: number,
  uSegs: number,
  vSegs: number,
): THREE.BufferGeometry {
  const cols = uSegs;
  const rows = vSegs;
  const vertsPerRow = cols + 1;
  const totalVerts = (rows + 1) * vertsPerRow;

  const positions = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const petalUvs = new Float32Array(totalVerts * 2);
  const colors = new Float32Array(totalVerts * 3);
  const indices: number[] = [];

  const q = new THREE.Quaternion()
    .setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw)
    .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), pitch));
  const rotMat = new THREE.Matrix4().makeRotationFromQuaternion(q);
  const vPos = new THREE.Vector3();

  for (let i = 0; i <= rows; i++) {
    const v = i / rows;
    const profile = Math.sin(Math.pow(v, 0.62) * Math.PI) * (1.0 - v * 0.15);
    const waveZ = Math.sin(v * Math.PI * 1.4) * 0.008;

    for (let j = 0; j <= cols; j++) {
      const u = j / cols;
      const s = u * 2 - 1;
      const x = s * width * 0.5 * profile;
      const yLocal = v * length;
      const zLocal = waveZ - (1 - s * s) * 0.004;

      vPos.set(x, yLocal, zLocal).applyMatrix4(rotMat);

      const idx = i * vertsPerRow + j;
      positions[idx * 3] = vPos.x;
      positions[idx * 3 + 1] = vPos.y;
      positions[idx * 3 + 2] = vPos.z;

      uvs[idx * 2] = u;
      uvs[idx * 2 + 1] = v;
      petalUvs[idx * 2] = u;
      petalUvs[idx * 2 + 1] = v;

      const ao = 0.68 + 0.32 * Math.pow(v, 0.45);
      colors[idx * 3] = ao;
      colors[idx * 3 + 1] = ao;
      colors[idx * 3 + 2] = ao;
    }

    if (i < rows) {
      for (let j = 0; j < cols; j++) {
        const a = i * vertsPerRow + j;
        const b = a + 1;
        const d = a + vertsPerRow;
        const e = d + 1;
        indices.push(a, b, d, b, e, d);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('aPetalUv', new THREE.BufferAttribute(petalUvs, 2));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export const SUNFLOWER_SPECIES: FlowerSpeciesDefinition = {
  id: 'sunflower',
  commonName: 'Evening Gold Sunflower',
  botanicalName: 'Helianthus annuus',
  fact: 'Mature sunflowers face east and gently nod under the weight of their spiral Fibonacci seed head.',
  height: 0.96,
  palette: {
    baseColor: '#7d3e05',
    midColor: '#d98f16',
    tipColor: '#f5c742',
    subsurfaceColor: '#f0a624',
    sheenColor: '#ffe07d',
  },
  collider: {
    offset: [0.02, 0.88, 0.04],
    radius: 0.19,
  },
  inspectPose: {
    cameraOffset: [0.24, 0.96, 0.44],
    targetOffset: [0.02, 0.88, 0.04],
  },
  glbPath: '/models/flowers/sunflower_hero.glb',
  buildGeometry: (lod: FlowerLodLevel) => {
    const rng = createRng(7402);
    const petalCount = lod === 0 ? 32 : lod === 1 ? 20 : 12;
    const uSegs = lod === 0 ? 4 : 2;
    const vSegs = lod === 0 ? 7 : 4;

    const headCenter = new THREE.Vector3(0.02, 0.88, 0.03);
    // Face forward & slightly downward (+Z)
    const headRot = new THREE.Matrix4().makeRotationX(1.18);

    const petalParts: MergePart[] = [];
    for (let i = 0; i < petalCount; i++) {
      const isBackRing = i % 2 === 1;
      const yaw = (i / petalCount) * Math.PI * 2 + (rng() - 0.5) * 0.06;
      const pitch = (isBackRing ? 1.52 : 1.38) + (rng() - 0.5) * 0.08;
      let geo = buildSunflowerRay(
        0.028,
        0.095 + (rng() - 0.5) * 0.012,
        yaw,
        pitch,
        uSegs,
        vSegs,
      );
      geo.translate(Math.sin(yaw) * 0.066, isBackRing ? -0.005 : 0.002, Math.cos(yaw) * 0.066);
      geo.applyMatrix4(headRot);
      geo.translate(headCenter.x, headCenter.y, headCenter.z);
      if (lod === 0) geo = solidifyPetalGeometry(geo, 0.0012);
      petalParts.push({ geo, petalSeed: rng() });
    }

    // Foliage: dark spiral seed disc, green involucral bracts, sturdy nodding stem, broad leaves
    const foliageParts: MergePart[] = [];
    const discGeo = new THREE.SphereGeometry(0.072, lod === 0 ? 24 : 12, lod === 0 ? 14 : 8, 0, Math.PI * 2, 0, Math.PI * 0.5);
    discGeo.scale(1.0, 0.34, 1.0);
    const dPos = discGeo.attributes.position as THREE.BufferAttribute;
    const dCols = new Float32Array(dPos.count * 3);
    for (let i = 0; i < dPos.count; i++) {
      const x = dPos.getX(i);
      const y = dPos.getY(i);
      const z = dPos.getZ(i);
      const r = Math.hypot(x, z) / 0.072;
      const spiral = Math.sin(r * 28.0 + Math.atan2(z, x) * 13.0) * 0.0018;
      dPos.setY(i, y + spiral);
      // Dark brown center transitioning to warm bronze-ochre outer floret ring
      dCols[i * 3] = THREE.MathUtils.lerp(0.14, 0.34, r);
      dCols[i * 3 + 1] = THREE.MathUtils.lerp(0.08, 0.21, r);
      dCols[i * 3 + 2] = THREE.MathUtils.lerp(0.04, 0.08, r);
    }
    discGeo.setAttribute('color', new THREE.BufferAttribute(dCols, 3));
    discGeo.computeVertexNormals();
    discGeo.applyMatrix4(headRot);
    discGeo.translate(headCenter.x, headCenter.y, headCenter.z);
    foliageParts.push({ geo: discGeo });

    // Fleshy green receptacle dome + 2 staggered tiers of pointed involucral phyllaries (bracts)
    const recGeo = new THREE.SphereGeometry(0.068, lod === 0 ? 16 : 8, lod === 0 ? 8 : 5, 0, Math.PI * 2, Math.PI * 0.5, Math.PI * 0.5);
    recGeo.scale(1.0, 0.45, 1.0);
    const rPos = recGeo.attributes.position as THREE.BufferAttribute;
    const rCols = new Float32Array(rPos.count * 3);
    for (let i = 0; i < rPos.count; i++) {
      rCols[i * 3] = 0.14;
      rCols[i * 3 + 1] = 0.25;
      rCols[i * 3 + 2] = 0.13;
    }
    recGeo.setAttribute('color', new THREE.BufferAttribute(rCols, 3));
    recGeo.applyMatrix4(headRot);
    recGeo.translate(headCenter.x, headCenter.y, headCenter.z);
    foliageParts.push({ geo: recGeo });

    const bractTiers = lod === 0 ? [16, 12] : [8];
    const bractBase = new THREE.Color('#1d3520');
    const bractTip = new THREE.Color('#3a6136');
    bractTiers.forEach((count, tierIdx) => {
      const rOff = tierIdx === 0 ? 0.052 : 0.036;
      const yOff = tierIdx === 0 ? -0.01 : -0.022;
      for (let b = 0; b < count; b++) {
        const yaw = (b / count) * Math.PI * 2 + tierIdx * 0.22;
        const bractGeo = createBractGeometry(
          0.022 - tierIdx * 0.004,
          0.048 - tierIdx * 0.008,
          0.012,
          bractBase,
          bractTip,
          lod === 0 ? 5 : 3,
        );
        bractGeo.rotateX(Math.PI * 0.46 + tierIdx * 0.18);
        bractGeo.rotateY(yaw);
        bractGeo.translate(Math.sin(yaw) * rOff, yOff, Math.cos(yaw) * rOff);
        bractGeo.applyMatrix4(headRot);
        bractGeo.translate(headCenter.x, headCenter.y, headCenter.z);
        foliageParts.push({ geo: bractGeo });
      }
    });

    const stemCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(-0.01, 0.32, 0.005),
      new THREE.Vector3(0.012, 0.68, -0.005),
      new THREE.Vector3(headCenter.x, headCenter.y - 0.02, headCenter.z - 0.02),
    ]);
    foliageParts.push({
      geo: createTaperedStem(
        stemCurve,
        0.014,
        0.0095,
        lod === 0 ? 8 : 5,
        lod === 0 ? 16 : 8,
        new THREE.Color('#1a301d'),
        new THREE.Color('#2b4a2e'),
      ),
    });

    const leafCount = lod === 0 ? 5 : lod === 1 ? 3 : 2;
    for (let l = 0; l < leafCount; l++) {
      const t = 0.22 + (l / leafCount) * 0.52;
      const pt = stemCurve.getPointAt(t);
      const yaw = l * 2.2 + 0.3;
      const leafGeo = createLeafBlade(
        0.16 - t * 0.05,
        0.105 - t * 0.03,
        lod === 0 ? 6 : 3,
        lod === 0 ? 0.0035 : 0,
        new THREE.Color('#1b331e'),
        new THREE.Color('#2c4b30'),
      );
      leafGeo.rotateX(0.32);
      leafGeo.rotateY(yaw);
      leafGeo.translate(pt.x, pt.y, pt.z);
      foliageParts.push({ geo: leafGeo });
    }

    return {
      petals: mergeFlowerParts(petalParts, true),
      foliage: mergeFlowerParts(foliageParts, false),
    };
  },
};
