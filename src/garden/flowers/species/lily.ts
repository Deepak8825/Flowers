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

function buildLilyTepal(
  width: number,
  length: number,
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
  const origin = new THREE.Vector3(0, baseY, 0);
  const vPos = new THREE.Vector3();

  for (let i = 0; i <= rows; i++) {
    const v = i / rows;
    // Lanceolate lily tepal: tapers smoothly to a graceful pointed tip
    const profile = Math.sin(Math.pow(v, 0.65) * Math.PI) * (1.0 - v * 0.22);
    // Trumpet flare + outward recurve at tip
    const recurveZ = Math.pow(v, 1.9) * 0.048;

    for (let j = 0; j <= cols; j++) {
      const u = j / cols;
      const s = u * 2 - 1;

      const x = s * width * 0.5 * profile;
      const yLocal = v * length;
      // Subtle raised central midrib + gentle margin wave
      const midribZ = -(1 - Math.abs(s)) * 0.006 * Math.sin(v * Math.PI);
      const zLocal = recurveZ + midribZ;

      vPos.set(x, yLocal, zLocal).applyMatrix4(rotMat).add(origin);

      const idx = i * vertsPerRow + j;
      positions[idx * 3] = vPos.x;
      positions[idx * 3 + 1] = vPos.y;
      positions[idx * 3 + 2] = vPos.z;

      uvs[idx * 2] = u;
      uvs[idx * 2 + 1] = v;
      petalUvs[idx * 2] = u;
      petalUvs[idx * 2 + 1] = v;

      const ao = THREE.MathUtils.lerp(innerAo, 1.0, Math.pow(v, 0.45));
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

export const LILY_SPECIES: FlowerSpeciesDefinition = {
  id: 'lily',
  commonName: 'Moonlight Trumpet Lily',
  botanicalName: 'Lilium regale',
  fact: 'Large ivory-white lily tepals reflect up to 65% of ambient moonlight, acting as visual beacons for night pollinators.',
  height: 0.72,
  palette: {
    baseColor: '#6d8042',
    midColor: '#eceee6',
    tipColor: '#ffffff',
    subsurfaceColor: '#dbe8c5',
    sheenColor: '#ffffff',
  },
  collider: {
    offset: [0.02, 0.66, 0.04],
    radius: 0.16,
  },
  inspectPose: {
    cameraOffset: [0.22, 0.78, 0.4],
    targetOffset: [0.02, 0.65, 0.04],
  },
  glbPath: '/models/flowers/lily_hero.glb',
  buildGeometry: (lod: FlowerLodLevel) => {
    const rng = createRng(5109);
    const uSegs = lod === 0 ? 8 : lod === 1 ? 5 : 3;
    const vSegs = lod === 0 ? 11 : lod === 1 ? 6 : 4;
    const petalParts: MergePart[] = [];
    const foliageParts: MergePart[] = [];

    // Trumpet bloom tilted slightly forward (+Z)
    const bloomTilt = new THREE.Matrix4().makeRotationX(0.42);
    const bloomOrigin = new THREE.Vector3(0.02, 0.64, 0.02);

    // 3 inner + 3 outer tepals
    for (let w = 0; w < 2; w++) {
      const isOuter = w === 1;
      for (let k = 0; k < 3; k++) {
        const yaw = (k * (Math.PI * 2)) / 3 + (isOuter ? Math.PI / 3 : 0);
        let geo = buildLilyTepal(
          isOuter ? 0.048 : 0.056,
          0.145,
          yaw,
          isOuter ? 0.56 : 0.48,
          0,
          uSegs,
          vSegs,
          isOuter ? 0.72 : 0.62,
        );
        geo.applyMatrix4(bloomTilt);
        geo.translate(bloomOrigin.x, bloomOrigin.y, bloomOrigin.z);
        if (lod === 0) geo = solidifyPetalGeometry(geo, 0.0013);
        petalParts.push({ geo, petalSeed: rng() });
      }
    }

    // 6 Protruding slender stamens + rust-orange versatile anthers + central style/stigma
    if (lod < 2) {
      const filBase = new THREE.Color('#7a946b');
      const filTip = new THREE.Color('#dbe3cc');

      // Central style & 3-lobed stigma
      const styleCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0, 0.06, 0.008),
        new THREE.Vector3(0, 0.12, 0.018),
      ]);
      const styleGeo = createTaperedStem(styleCurve, 0.0022, 0.0016, 5, 6, filBase, new THREE.Color('#9db570'));
      styleGeo.applyMatrix4(bloomTilt);
      styleGeo.translate(bloomOrigin.x, bloomOrigin.y, bloomOrigin.z);
      foliageParts.push({ geo: styleGeo });

      const stigmaGeo = new THREE.SphereGeometry(0.0042, 6, 5);
      stigmaGeo.scale(1.15, 0.85, 1.15);
      stigmaGeo.translate(0, 0.122, 0.018);
      stigmaGeo.applyMatrix4(bloomTilt);
      stigmaGeo.translate(bloomOrigin.x, bloomOrigin.y, bloomOrigin.z);
      petalParts.push({ geo: tagReproductiveGeometry(stigmaGeo, '#94ab63'), petalSeed: 0.5 });

      for (let s = 0; s < 6; s++) {
        const yaw = (s / 6) * Math.PI * 2 + 0.2;
        const filCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(0, 0, 0),
          new THREE.Vector3(Math.sin(yaw) * 0.015, 0.055, Math.cos(yaw) * 0.015),
          new THREE.Vector3(Math.sin(yaw) * 0.028, 0.105, Math.cos(yaw) * 0.028),
        ]);
        const filGeo = createTaperedStem(filCurve, 0.0018, 0.0011, 4, 6, filBase, filTip);
        filGeo.applyMatrix4(bloomTilt);
        filGeo.translate(bloomOrigin.x, bloomOrigin.y, bloomOrigin.z);
        foliageParts.push({ geo: filGeo });

        const antherGeo = new THREE.CapsuleGeometry(0.0034, 0.013, 3, 5);
        antherGeo.rotateZ(Math.PI * 0.44);
        antherGeo.rotateY(yaw);
        antherGeo.translate(Math.sin(yaw) * 0.028, 0.106, Math.cos(yaw) * 0.028);
        antherGeo.applyMatrix4(bloomTilt);
        antherGeo.translate(bloomOrigin.x, bloomOrigin.y, bloomOrigin.z);
        petalParts.push({ geo: tagReproductiveGeometry(antherGeo, '#b83c14'), petalSeed: rng() });
      }
    }

    // Sturdy stem + whorled lance-shaped leaves
    const stemCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(-0.008, 0.22, 0.005),
      new THREE.Vector3(0.01, 0.45, -0.004),
      new THREE.Vector3(bloomOrigin.x, bloomOrigin.y, bloomOrigin.z),
    ]);
    foliageParts.push({
      geo: createTaperedStem(
        stemCurve,
        0.008,
        0.0055,
        lod === 0 ? 8 : 5,
        lod === 0 ? 16 : 8,
        new THREE.Color('#192d1c'),
        new THREE.Color('#2a482d'),
      ),
    });

    const leafCount = lod === 0 ? 8 : lod === 1 ? 5 : 2;
    for (let l = 0; l < leafCount; l++) {
      const t = 0.22 + (l / leafCount) * 0.55;
      const pt = stemCurve.getPointAt(t);
      const yaw = l * 2.35;
      const leafGeo = createLeafBlade(
        0.12 - t * 0.04,
        0.026,
        lod === 0 ? 6 : 3,
        0,
        new THREE.Color('#1d3520'),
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
