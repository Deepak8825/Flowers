import * as THREE from 'three';
import { FlowerLodLevel, FlowerSpeciesDefinition } from '../types';
import {
  createBractGeometry,
  createLeafBlade,
  createTaperedStem,
  mergeFlowerParts,
  MergePart,
  solidifyPetalGeometry,
  tagReproductiveGeometry,
} from '../geometryHelpers';
import { createRng } from '@/utils/noise';

/**
 * Builds a drooping 6-lobed campanulate (bell-shaped) bluebell bloom.
 */
function buildBluebellBloom(
  radialSegs: number,
  heightSegs: number,
  scale: number,
): THREE.BufferGeometry {
  const cols = radialSegs;
  const rows = heightSegs;
  const vertsPerRow = cols + 1;
  const totalVerts = (rows + 1) * vertsPerRow;

  const positions = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const petalUvs = new Float32Array(totalVerts * 2);
  const colors = new Float32Array(totalVerts * 3);
  const indices: number[] = [];

  for (let i = 0; i <= rows; i++) {
    const v = i / rows; // 0 = narrow stem attachment (top), 1 = flared scalloped rim (bottom)
    // Tubular upper throat flaring into 6 recurved lobes at the mouth
    const baseR = (0.0045 + Math.pow(v, 1.45) * 0.015) * scale;
    const y = -v * 0.036 * scale;

    for (let j = 0; j <= cols; j++) {
      const u = j / cols;
      const theta = u * Math.PI * 2;
      // 6-lobed scalloped & recurved mouth flare at v > 0.60
      const lobe = Math.cos(theta * 6.0);
      const flareT = Math.max(0, (v - 0.6) / 0.4);
      const r = baseR + Math.pow(flareT, 1.65) * (0.0085 + lobe * 0.0042) * scale;
      const yScallop = y - flareT * Math.max(0, lobe) * 0.0052 * scale;

      const idx = i * vertsPerRow + j;
      positions[idx * 3] = Math.cos(theta) * r;
      positions[idx * 3 + 1] = yScallop;
      positions[idx * 3 + 2] = Math.sin(theta) * r;

      uvs[idx * 2] = u;
      uvs[idx * 2 + 1] = v;
      petalUvs[idx * 2] = u;
      petalUvs[idx * 2 + 1] = v;

      const ao = THREE.MathUtils.lerp(0.62, 1.0, v);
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
        indices.push(a, d, b, b, d, e);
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

export const BLUEBELL_SPECIES: FlowerSpeciesDefinition = {
  id: 'bluebell',
  commonName: 'Nocturnal Wood Bluebell',
  botanicalName: 'Hyacinthoides non-scripta',
  fact: 'Arching racemes carry nodding violet-blue bells along one side of the stem, glowing softly in cool moonlight.',
  height: 0.4,
  palette: {
    baseColor: '#1f2e75',
    midColor: '#4c6ad4',
    tipColor: '#98b2ff',
    subsurfaceColor: '#6f8ef5',
    sheenColor: '#c9d8ff',
  },
  collider: {
    offset: [0.05, 0.31, 0.03],
    radius: 0.13,
  },
  inspectPose: {
    cameraOffset: [0.22, 0.36, 0.3],
    targetOffset: [0.05, 0.29, 0.03],
  },
  buildGeometry: (lod: FlowerLodLevel) => {
    const rng = createRng(9103);
    const petalParts: MergePart[] = [];
    const foliageParts: MergePart[] = [];

    // Graceful arching raceme stem
    const stemCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0.01, 0.16, 0.005),
      new THREE.Vector3(0.04, 0.3, 0.02),
      new THREE.Vector3(0.09, 0.37, 0.045),
      new THREE.Vector3(0.14, 0.33, 0.07),
    ]);

    foliageParts.push({
      geo: createTaperedStem(
        stemCurve,
        0.0042,
        0.0022,
        lod === 0 ? 7 : 5,
        lod === 0 ? 18 : 9,
        new THREE.Color('#1c3322'),
        new THREE.Color('#2e4f34'),
      ),
    });

    // Hanging bells along upper one-sided arching raceme
    const bellCount = lod === 0 ? 9 : lod === 1 ? 5 : 3;
    const radialSegs = lod === 0 ? 18 : lod === 1 ? 12 : 8;
    const heightSegs = lod === 0 ? 8 : 5;

    for (let b = 0; b < bellCount; b++) {
      const frac = b / Math.max(1, bellCount - 1);
      const t = 0.52 + frac * 0.46;
      const pt = stemCurve.getPointAt(t);
      const bellScale = 1.08 - frac * 0.34;

      // Twin narrow linear bracts at each pedicel base (Hero LOD)
      if (lod === 0) {
        const bractGeo = createBractGeometry(
          0.0035,
          0.016 * bellScale,
          0.004,
          new THREE.Color('#2b3b4f'),
          new THREE.Color('#4a5082'),
          3,
        );
        bractGeo.rotateX(0.75);
        bractGeo.rotateY(0.5);
        bractGeo.translate(pt.x, pt.y, pt.z);
        foliageParts.push({ geo: bractGeo });
      }

      // Tiny curved pedicel stalk connecting stem to bell
      const pedicelEnd = new THREE.Vector3(
        pt.x + 0.018 * bellScale,
        pt.y - 0.016 * bellScale,
        pt.z + 0.014 * bellScale,
      );
      const pedCurve = new THREE.CatmullRomCurve3([
        pt.clone(),
        new THREE.Vector3(pt.x + 0.01 * bellScale, pt.y + 0.004, pt.z + 0.008 * bellScale),
        pedicelEnd,
      ]);
      foliageParts.push({
        geo: createTaperedStem(pedCurve, 0.0014, 0.0011, 4, 4, new THREE.Color('#2a4930'), new THREE.Color('#375a3c')),
      });

      let bellGeo = buildBluebellBloom(radialSegs, heightSegs, bellScale);
      bellGeo.rotateZ(0.22);
      bellGeo.rotateX(0.18);
      bellGeo.translate(pedicelEnd.x, pedicelEnd.y, pedicelEnd.z);
      if (lod === 0) bellGeo = solidifyPetalGeometry(bellGeo, 0.001);
      petalParts.push({ geo: bellGeo, petalSeed: rng() });

      // Cream-white interior anthers inside bell throat (Hero LOD)
      if (lod === 0) {
        const antherCluster = new THREE.SphereGeometry(0.0028 * bellScale, 5, 4);
        antherCluster.translate(pedicelEnd.x + 0.003, pedicelEnd.y - 0.021 * bellScale, pedicelEnd.z + 0.003);
        petalParts.push({
          geo: tagReproductiveGeometry(antherCluster, '#ebe6cf'),
          petalSeed: rng(),
        });
      }
    }

    // Arching strap-like basal leaves
    const leafCount = lod === 0 ? 5 : lod === 1 ? 3 : 2;
    for (let l = 0; l < leafCount; l++) {
      const yaw = (l / leafCount) * Math.PI * 2 + 0.25;
      const leafGeo = createLeafBlade(
        0.16 + rng() * 0.04,
        0.018,
        lod === 0 ? 6 : 3,
        0,
        new THREE.Color('#193020'),
        new THREE.Color('#2a4831'),
      );
      leafGeo.rotateX(-0.55 - rng() * 0.25);
      leafGeo.rotateY(yaw);
      leafGeo.translate(0, 0.015, 0);
      foliageParts.push({ geo: leafGeo });
    }

    return {
      petals: mergeFlowerParts(petalParts, true),
      foliage: mergeFlowerParts(foliageParts, false),
    };
  },
};
