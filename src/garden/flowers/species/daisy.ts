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

function buildRayPetal(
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
    const profile = Math.sin(Math.pow(v, 0.55) * Math.PI) * 0.85 + 0.15 * (1 - v);
    const droopZ = v * v * 0.012;

    for (let j = 0; j <= cols; j++) {
      const u = j / cols;
      const s = u * 2 - 1;
      const x = s * width * 0.5 * profile;
      const yLocal = v * length;
      const zLocal = droopZ - (1 - s * s) * 0.002;

      vPos.set(x, yLocal, zLocal).applyMatrix4(rotMat);

      const idx = i * vertsPerRow + j;
      positions[idx * 3] = vPos.x;
      positions[idx * 3 + 1] = vPos.y;
      positions[idx * 3 + 2] = vPos.z;

      uvs[idx * 2] = u;
      uvs[idx * 2 + 1] = v;
      petalUvs[idx * 2] = u;
      petalUvs[idx * 2 + 1] = v;

      const ao = 0.72 + 0.28 * Math.pow(v, 0.5);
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

export const DAISY_SPECIES: FlowerSpeciesDefinition = {
  id: 'daisy',
  commonName: 'Moonlit Oxeye Daisy',
  botanicalName: 'Leucanthemum vulgare',
  fact: 'Bright white ray florets surround a golden composite disc of hundreds of tiny fertile florets.',
  height: 0.42,
  palette: {
    baseColor: '#a8b7cc',
    midColor: '#dde5f2',
    tipColor: '#f7faff',
    subsurfaceColor: '#c8d9f5',
    sheenColor: '#ffffff',
  },
  collider: {
    offset: [0.01, 0.39, 0.01],
    radius: 0.12,
  },
  inspectPose: {
    cameraOffset: [0.16, 0.54, 0.26],
    targetOffset: [0.01, 0.39, 0.01],
  },
  buildGeometry: (lod: FlowerLodLevel) => {
    const rng = createRng(6201);
    const petalCount = lod === 0 ? 38 : lod === 1 ? 18 : 10;
    const uSegs = lod === 0 ? 4 : 2;
    const vSegs = lod === 0 ? 7 : 4;

    const headCenter = new THREE.Vector3(0.01, 0.39, 0.01);
    const headTilt = new THREE.Matrix4().makeRotationX(0.28);

    const petalParts: MergePart[] = [];
    for (let i = 0; i < petalCount; i++) {
      const isOuter = i % 2 === 1;
      const yaw = (i / petalCount) * Math.PI * 2 + (rng() - 0.5) * 0.06;
      const pitch = (isOuter ? 1.46 : 1.34) + (rng() - 0.5) * 0.1;
      let geo = buildRayPetal(0.013, 0.066 + (rng() - 0.5) * 0.008, yaw, pitch, uSegs, vSegs);
      geo.translate(Math.sin(yaw) * 0.018, isOuter ? -0.001 : 0.001, Math.cos(yaw) * 0.018);
      geo.applyMatrix4(headTilt);
      geo.translate(headCenter.x, headCenter.y, headCenter.z);
      if (lod === 0) geo = solidifyPetalGeometry(geo, 0.001);
      petalParts.push({ geo, petalSeed: rng() });
    }

    // Foliage: golden disc floret dome + green involucre + slender stem + basal leaves
    const foliageParts: MergePart[] = [];
    const discGeo = new THREE.SphereGeometry(0.023, lod === 0 ? 18 : 10, lod === 0 ? 12 : 8, 0, Math.PI * 2, 0, Math.PI * 0.55);
    discGeo.scale(1.0, 0.62, 1.0);
    const dPos = discGeo.attributes.position as THREE.BufferAttribute;
    const dCols = new Float32Array(dPos.count * 3);
    for (let i = 0; i < dPos.count; i++) {
      const y = dPos.getY(i);
      const bump = (Math.sin(dPos.getX(i) * 420) * Math.cos(dPos.getZ(i) * 420)) * 0.0012;
      dPos.setY(i, y + bump);
      const t = THREE.MathUtils.clamp(y / 0.014, 0, 1);
      dCols[i * 3] = THREE.MathUtils.lerp(0.62, 0.92, t);
      dCols[i * 3 + 1] = THREE.MathUtils.lerp(0.42, 0.74, t);
      dCols[i * 3 + 2] = THREE.MathUtils.lerp(0.08, 0.18, t);
    }
    discGeo.setAttribute('color', new THREE.BufferAttribute(dCols, 3));
    discGeo.computeVertexNormals();
    discGeo.applyMatrix4(headTilt);
    discGeo.translate(headCenter.x, headCenter.y, headCenter.z);
    foliageParts.push({ geo: discGeo });

    // Multi-layered green involucral phyllaries (bracts) cupping the underside
    const bractCount = lod === 0 ? 14 : lod === 1 ? 8 : 5;
    const bractBase = new THREE.Color('#213b22');
    const bractTip = new THREE.Color('#3c6138');
    for (let b = 0; b < bractCount; b++) {
      const yaw = (b / bractCount) * Math.PI * 2;
      const bractGeo = createBractGeometry(0.009, 0.022, 0.005, bractBase, bractTip, lod === 0 ? 4 : 2);
      bractGeo.rotateX(Math.PI * 0.42);
      bractGeo.rotateY(yaw);
      bractGeo.translate(Math.sin(yaw) * 0.008, -0.006, Math.cos(yaw) * 0.008);
      bractGeo.applyMatrix4(headTilt);
      bractGeo.translate(headCenter.x, headCenter.y, headCenter.z);
      foliageParts.push({ geo: bractGeo });
    }

    const stemCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(-0.008, 0.13, 0.004),
      new THREE.Vector3(0.006, 0.27, -0.004),
      new THREE.Vector3(headCenter.x, headCenter.y - 0.005, headCenter.z),
    ]);
    foliageParts.push({
      geo: createTaperedStem(
        stemCurve,
        0.0048,
        0.0035,
        lod === 0 ? 7 : 5,
        lod === 0 ? 14 : 7,
        new THREE.Color('#1c3320'),
        new THREE.Color('#2d4d30'),
      ),
    });

    const leafCount = lod === 0 ? 5 : lod === 1 ? 3 : 2;
    for (let l = 0; l < leafCount; l++) {
      const yaw = (l / leafCount) * Math.PI * 2 + 0.4;
      const leafGeo = createLeafBlade(
        0.085,
        0.026,
        lod === 0 ? 6 : 3,
        lod === 0 ? 0.003 : 0,
        new THREE.Color('#1e3621'),
        new THREE.Color('#2c4b2f'),
      );
      leafGeo.rotateX(-0.35);
      leafGeo.rotateY(yaw);
      leafGeo.translate(0, 0.02 + l * 0.025, 0);
      foliageParts.push({ geo: leafGeo });
    }

    return {
      petals: mergeFlowerParts(petalParts, true),
      foliage: mergeFlowerParts(foliageParts, false),
    };
  },
};
