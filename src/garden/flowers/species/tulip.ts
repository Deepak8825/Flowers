import * as THREE from 'three';
import { FlowerLodLevel, FlowerSpeciesDefinition } from '../types';
import {
  createLeafBlade,
  createTaperedStem,
  mergeFlowerParts,
  MergePart,
  solidifyPetalGeometry,
  tagReproductiveGeometry,
} from '../geometryHelpers';
import { createRng } from '@/utils/noise';

function buildTulipTepal(
  width: number,
  height: number,
  cupDepth: number,
  radialOut: number,
  yaw: number,
  tilt: number,
  baseY: number,
  uSegs: number,
  vSegs: number,
  innerAo: number,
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
    .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), tilt));
  const rotMat = new THREE.Matrix4().makeRotationFromQuaternion(q);
  const origin = new THREE.Vector3(Math.sin(yaw) * radialOut, baseY, Math.cos(yaw) * radialOut);
  const vPos = new THREE.Vector3();

  for (let i = 0; i <= rows; i++) {
    const v = i / rows;
    // Classic tulip ovate-goblet silhouette: swells in mid-lower half, tapers gently to rounded point
    const profile = Math.sin(Math.pow(v, 0.58) * Math.PI) * (0.45 + 0.65 * Math.sin(v * Math.PI * 0.75));
    // Goblet inward curve at upper half
    const gobletCurveZ = Math.sin(v * Math.PI * 0.92) * 0.018 - Math.pow(v, 2.2) * 0.016;

    for (let j = 0; j <= cols; j++) {
      const u = j / cols;
      const s = u * 2 - 1;

      const x = s * width * 0.5 * profile;
      const yLocal = v * height;
      // Deep lateral cup wrapping around center
      const cupZ = -(1 - s * s) * cupDepth * Math.sin(v * Math.PI * 0.85) + gobletCurveZ;

      vPos.set(x, yLocal, cupZ).applyMatrix4(rotMat).add(origin);

      const idx = i * vertsPerRow + j;
      positions[idx * 3] = vPos.x;
      positions[idx * 3 + 1] = vPos.y;
      positions[idx * 3 + 2] = vPos.z;

      uvs[idx * 2] = u;
      uvs[idx * 2 + 1] = v;
      petalUvs[idx * 2] = u;
      petalUvs[idx * 2 + 1] = v;

      const ao = THREE.MathUtils.lerp(innerAo, 1.0, Math.pow(v, 0.5));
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

export const TULIP_SPECIES: FlowerSpeciesDefinition = {
  id: 'tulip',
  commonName: 'Velvet Queen Tulip',
  botanicalName: 'Tulipa × gesneriana',
  fact: 'Tulip tepals close tightly as night temperatures drop, trapping warmth around the inner stamens until dawn.',
  height: 0.48,
  palette: {
    baseColor: '#2e081d',
    midColor: '#8c2249',
    tipColor: '#d97192',
    subsurfaceColor: '#e85b84',
    sheenColor: '#f5b8ca',
  },
  collider: {
    offset: [0.01, 0.43, 0.01],
    radius: 0.12,
  },
  inspectPose: {
    cameraOffset: [0.18, 0.56, 0.3],
    targetOffset: [0.01, 0.43, 0.01],
  },
  buildGeometry: (lod: FlowerLodLevel) => {
    const rng = createRng(2107);
    const uSegs = lod === 0 ? 8 : lod === 1 ? 5 : 3;
    const vSegs = lod === 0 ? 10 : lod === 1 ? 6 : 4;
    const bloomCenter = new THREE.Vector3(0.01, 0.39, 0.01);
    const petalParts: MergePart[] = [];

    // 3 inner tepals + 3 outer tepals staggered at 60 deg
    for (let w = 0; w < 2; w++) {
      const isOuter = w === 1;
      for (let k = 0; k < 3; k++) {
        const yaw = (k * (Math.PI * 2)) / 3 + (isOuter ? Math.PI / 3 : 0) + (rng() - 0.5) * 0.08;
        const tilt = isOuter ? 0.36 : 0.24;
        const radialOut = isOuter ? 0.014 : 0.009;
        const seed = rng();

        let geo = buildTulipTepal(
          isOuter ? 0.056 : 0.052,
          isOuter ? 0.095 : 0.098,
          isOuter ? 0.022 : 0.02,
          radialOut,
          yaw,
          tilt,
          bloomCenter.y,
          uSegs,
          vSegs,
          isOuter ? 0.65 : 0.5,
        );
        geo.translate(bloomCenter.x, 0, bloomCenter.z);
        if (lod === 0) geo = solidifyPetalGeometry(geo, 0.0014);
        petalParts.push({ geo, petalSeed: seed });
      }
    }

    // Central 3-lobed pale-gold stigma & 6 dark-anthered stamens (visible in Top View)
    if (lod <= 1) {
      const pistil = new THREE.CylinderGeometry(0.0032, 0.0042, 0.036, lod === 0 ? 7 : 5);
      pistil.translate(bloomCenter.x, bloomCenter.y + 0.022, bloomCenter.z);
      petalParts.push({
        geo: tagReproductiveGeometry(pistil, '#c7b863'),
        petalSeed: 0.5,
      });

      const stamenCount = lod === 0 ? 6 : 3;
      for (let s = 0; s < stamenCount; s++) {
        const ang = (s / stamenCount) * Math.PI * 2;
        const r = 0.0095;
        const filament = new THREE.CylinderGeometry(0.0011, 0.0014, 0.028, 5);
        filament.translate(
          bloomCenter.x + Math.sin(ang) * r,
          bloomCenter.y + 0.018,
          bloomCenter.z + Math.cos(ang) * r,
        );
        petalParts.push({
          geo: tagReproductiveGeometry(filament, '#d4b46a'),
          petalSeed: 0.5,
        });

        const anther = new THREE.CylinderGeometry(0.002, 0.002, 0.011, 5);
        anther.translate(
          bloomCenter.x + Math.sin(ang) * r,
          bloomCenter.y + 0.036,
          bloomCenter.z + Math.cos(ang) * r,
        );
        petalParts.push({
          geo: tagReproductiveGeometry(anther, '#2b1b29'),
          petalSeed: 0.5,
        });
      }
    }

    const petals = mergeFlowerParts(petalParts, true);

    // Foliage: sturdy upright stem + 2 broad clasping basal leaves
    const foliageParts: MergePart[] = [];
    const stemBase = new THREE.Color('#1c3322');
    const stemTop = new THREE.Color('#2c4d32');

    const stemCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(-0.004, 0.14, 0.004),
      new THREE.Vector3(0.008, 0.28, 0.007),
      new THREE.Vector3(bloomCenter.x, bloomCenter.y + 0.005, bloomCenter.z),
    ]);
    foliageParts.push({
      geo: createTaperedStem(stemCurve, 0.0085, 0.0065, lod === 0 ? 8 : 5, lod === 0 ? 12 : 6, stemBase, stemTop),
    });

    const leafCount = lod === 2 ? 1 : 2;
    for (let l = 0; l < leafCount; l++) {
      const leafGeo = createLeafBlade(
        0.24 - l * 0.04,
        0.056 - l * 0.008,
        lod === 0 ? 8 : 4,
        0,
        new THREE.Color('#1a3323'),
        new THREE.Color('#2b4c36'),
      );
      // Tilt tulip leaves strongly upward so they clasp the lower stem
      leafGeo.rotateX(-1.05 - l * 0.1);
      leafGeo.rotateY(l * 2.7 + 0.5);
      leafGeo.translate(0, 0.03 + l * 0.04, 0);
      foliageParts.push({ geo: leafGeo });
    }

    const foliage = mergeFlowerParts(foliageParts, false);
    return { petals, foliage };
  },
};
