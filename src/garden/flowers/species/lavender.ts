import * as THREE from 'three';
import { FlowerLodLevel, FlowerSpeciesDefinition } from '../types';
import { createLeafBlade, createTaperedStem, mergeFlowerParts, MergePart } from '../geometryHelpers';
import { createRng } from '@/utils/noise';

function buildFloretCluster(
  x: number,
  y: number,
  z: number,
  yaw: number,
  scale: number,
  segs: number,
): THREE.BufferGeometry {
  // Flared tubular 2-lipped lavender floret (narrow calyx base -> flared corolla mouth)
  const geo = new THREE.CylinderGeometry(0.0082 * scale, 0.0032 * scale, 0.022 * scale, segs, 3);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const py = pos.getY(i);
    const t = THREE.MathUtils.clamp((py + 0.011 * scale) / (0.022 * scale), 0, 1);
    if (t > 0.65) {
      // Subtle bilabiate flare at mouth
      const px = pos.getX(i);
      const pz = pos.getZ(i);
      const ang = Math.atan2(pz, px);
      const lip = 1.0 + 0.25 * Math.cos(ang * 2.0) * ((t - 0.65) / 0.35);
      pos.setX(i, px * lip);
      pos.setZ(i, pz * lip);
    }
  }
  geo.computeVertexNormals();
  geo.rotateX(0.72);
  geo.rotateY(yaw);
  geo.translate(x, y, z);

  const pUv = new Float32Array(pos.count * 2);
  const cols = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const t = THREE.MathUtils.clamp((pos.getY(i) - (y - 0.012)) / 0.024, 0, 1);
    pUv[i * 2] = 0.5;
    pUv[i * 2 + 1] = t;
    const ao = 0.62 + t * 0.38;
    cols[i * 3] = ao;
    cols[i * 3 + 1] = ao;
    cols[i * 3 + 2] = ao;
  }
  geo.setAttribute('aPetalUv', new THREE.BufferAttribute(pUv, 2));
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return geo;
}

export const LAVENDER_SPECIES: FlowerSpeciesDefinition = {
  id: 'lavender',
  commonName: 'English Night Lavender',
  botanicalName: 'Lavandula angustifolia',
  fact: 'Tiny violet florets arranged in whorled spikes hold aromatic essential oils that attract nocturnal moths.',
  height: 0.58,
  palette: {
    baseColor: '#2d1c4d',
    midColor: '#6346a3',
    tipColor: '#9c83db',
    subsurfaceColor: '#8d72d6',
    sheenColor: '#c7b8f0',
  },
  collider: {
    offset: [0, 0.44, 0],
    radius: 0.16,
  },
  inspectPose: {
    cameraOffset: [0.22, 0.58, 0.34],
    targetOffset: [0, 0.46, 0],
  },
  buildGeometry: (lod: FlowerLodLevel) => {
    const rng = createRng(3304);
    const stemCount = lod === 0 ? 4 : lod === 1 ? 2 : 1;
    const tiersPerSpike = lod === 0 ? 8 : lod === 1 ? 6 : 4;
    const floretsPerTier = lod === 0 ? 5 : lod === 1 ? 4 : 3;
    const floretSegs = lod === 0 ? 6 : 4;

    const petalParts: MergePart[] = [];
    const foliageParts: MergePart[] = [];

    const stemBase = new THREE.Color('#27392e');
    const stemTop = new THREE.Color('#394f40');

    for (let s = 0; s < stemCount; s++) {
      const spreadAngle = (s / stemCount) * Math.PI * 2 + 0.4;
      const spreadR = s === 0 ? 0.01 : 0.055 + rng() * 0.025;
      const topX = Math.cos(spreadAngle) * spreadR;
      const topZ = Math.sin(spreadAngle) * spreadR;
      const spikeH = 0.52 + (rng() - 0.5) * 0.08;

      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(topX * 0.15, 0, topZ * 0.15),
        new THREE.Vector3(topX * 0.45, spikeH * 0.35, topZ * 0.45),
        new THREE.Vector3(topX * 0.85, spikeH * 0.72, topZ * 0.85),
        new THREE.Vector3(topX, spikeH, topZ),
      ]);

      foliageParts.push({
        geo: createTaperedStem(curve, 0.0038, 0.0022, lod === 0 ? 6 : 4, lod === 0 ? 12 : 6, stemBase, stemTop),
      });

      // Ascending whorled floret tiers along top 26% of stem
      for (let t = 0; t < tiersPerSpike; t++) {
        const frac = t / Math.max(1, tiersPerSpike - 1);
        const curveT = 0.74 + frac * 0.25;
        const pt = curve.getPointAt(curveT);
        const tierScale = 1.0 - frac * 0.38;

        for (let f = 0; f < floretsPerTier; f++) {
          const yaw = (f / floretsPerTier) * Math.PI * 2 + t * 0.7 + rng() * 0.25;
          const outR = 0.009 * tierScale;
          const fx = pt.x + Math.sin(yaw) * outR;
          const fz = pt.z + Math.cos(yaw) * outR;
          const fy = pt.y + (rng() - 0.5) * 0.004;

          petalParts.push({
            geo: buildFloretCluster(fx, fy, fz, yaw, tierScale, floretSegs),
            petalSeed: rng(),
          });
        }
      }
    }

    // Silvery-green narrow linear basal leaves
    const leafCount = lod === 0 ? 14 : lod === 1 ? 8 : 4;
    for (let l = 0; l < leafCount; l++) {
      const yaw = (l / leafCount) * Math.PI * 2 + rng() * 0.3;
      const leafGeo = createLeafBlade(
        0.11 + rng() * 0.04,
        0.012,
        lod === 0 ? 5 : 3,
        0,
        new THREE.Color('#273b30'),
        new THREE.Color('#42594a'),
      );
      leafGeo.rotateX(-0.75 - rng() * 0.35);
      leafGeo.rotateY(yaw);
      leafGeo.translate(Math.sin(yaw) * 0.012, 0.02 + rng() * 0.05, Math.cos(yaw) * 0.012);
      foliageParts.push({ geo: leafGeo });
    }

    return {
      petals: mergeFlowerParts(petalParts, true),
      foliage: mergeFlowerParts(foliageParts, false),
    };
  },
};
