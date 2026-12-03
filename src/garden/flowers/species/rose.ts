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

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5)); // ~137.508 deg

interface RosePetalParams {
  width: number;
  height: number;
  cupDepth: number;
  reflexCurl: number;
  tiltAngle: number;
  radialOffset: number;
  baseY: number;
  yaw: number;
  ruffleAmp: number;
  seed: number;
  uSegs: number;
  vSegs: number;
  innerAo: number;
}

function buildRosePetalGeometry(p: RosePetalParams): THREE.BufferGeometry {
  const cols = p.uSegs;
  const rows = p.vSegs;
  const vertsPerRow = cols + 1;
  const totalVerts = (rows + 1) * vertsPerRow;

  const positions = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const petalUvs = new Float32Array(totalVerts * 2);
  const colors = new Float32Array(totalVerts * 3);
  const indices: number[] = [];

  const rotMat = new THREE.Matrix4();
  const qYaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), p.yaw);
  const qTilt = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), p.tiltAngle);
  const qRoll = new THREE.Quaternion().setFromAxisAngle(
    new THREE.Vector3(0, 0, 1),
    (p.seed - 0.5) * 0.12,
  );
  qYaw.multiply(qTilt).multiply(qRoll);
  rotMat.makeRotationFromQuaternion(qYaw);

  const origin = new THREE.Vector3(
    Math.sin(p.yaw) * p.radialOffset,
    p.baseY,
    Math.cos(p.yaw) * p.radialOffset,
  );
  const vPos = new THREE.Vector3();

  for (let i = 0; i <= rows; i++) {
    const v = i / rows; // 0 = claw base, 1 = upper lip
    // Broadly rounded obovate rose petal silhouette: narrow claw, wide rounded upper lobe
    const obovate = Math.sin(Math.pow(v, 0.52) * Math.PI * 0.92) * (0.28 + 0.85 * Math.pow(v, 0.3));
    const roundedTop = 1.0 - 0.02 * Math.pow(v, 3.0);

    for (let j = 0; j <= cols; j++) {
      const u = j / cols;
      const s = u * 2 - 1; // -1..1 across petal width

      // Round off the top corners smoothly + add natural asymmetry
      const asym = 1.0 + 0.06 * Math.sin(v * 4.5 + p.seed * 9.4) * s;
      const cornerRound = Math.sqrt(Math.max(0.08, 1.0 - 0.28 * s * s * Math.pow(v, 2.5)));
      const x = s * p.width * 0.5 * obovate * asym;
      const yLocal = v * p.height * roundedTop * cornerRound;

      // Cupping across width (wraps inward around bloom center)
      const cupZ = -(1 - s * s) * p.cupDepth * Math.sin(v * Math.PI * 0.88);
      // Soft outward reflex lip curl at the upper 28% margin, tapered at corners
      const reflexT = Math.max(0, (v - 0.72) / 0.28);
      const isAged = p.seed > 0.80;
      const agedDroop = isAged ? reflexT * reflexT * 0.012 : 0.0;
      const reflexZ = reflexT * reflexT * p.reflexCurl * (1.0 - s * s * 0.45) + agedDroop;
      // Organic wave + fine crinkle along upper margin
      const ruffleZ =
        p.ruffleAmp *
        (Math.sin(s * 2.4 + p.seed * 6.28) + 0.35 * Math.cos(s * 5.6 + p.seed * 12.1)) *
        Math.pow(v, 2.1);

      const zLocal = cupZ + reflexZ + ruffleZ;

      vPos.set(x, yLocal, zLocal).applyMatrix4(rotMat).add(origin);

      const idx = i * vertsPerRow + j;
      positions[idx * 3] = vPos.x;
      positions[idx * 3 + 1] = vPos.y;
      positions[idx * 3 + 2] = vPos.z;

      uvs[idx * 2] = u;
      uvs[idx * 2 + 1] = v;
      petalUvs[idx * 2] = u;
      petalUvs[idx * 2 + 1] = v;

      // Subtle crevice AO at petal claw and inner whorls
      const ao = THREE.MathUtils.lerp(p.innerAo, 1.0, Math.pow(v, 0.65));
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

function buildReceptacle(radialSegs: number, baseCol: THREE.Color, topCol: THREE.Color): THREE.BufferGeometry {
  const profile = [
    new THREE.Vector2(0.005, 0.0),
    new THREE.Vector2(0.011, 0.008),
    new THREE.Vector2(0.016, 0.019),
    new THREE.Vector2(0.014, 0.028),
    new THREE.Vector2(0.009, 0.032),
  ];
  const geo = new THREE.LatheGeometry(profile, radialSegs);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const t = THREE.MathUtils.clamp(pos.getY(i) / 0.032, 0, 1);
    c.copy(baseCol).lerp(topCol, t);
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

function buildSepal(length: number, width: number, segs: number, col: THREE.Color): THREE.BufferGeometry {
  const geo = createLeafBlade(length, width, segs, 0, col.clone().multiplyScalar(0.85), col);
  // Arch sepal outward and droop slightly at tip
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const z = pos.getZ(i);
    const t = z / length;
    const y = pos.getY(i) - t * t * length * 0.25;
    pos.setY(i, y);
  }
  geo.computeVertexNormals();
  return geo;
}

export const ROSE_SPECIES: FlowerSpeciesDefinition = {
  id: 'rose',
  commonName: 'Midnight Damask Rose',
  botanicalName: 'Rosa × damascena',
  fact: 'Deep crimson rose petals scatter moonlight through velvety epidermal cells while releasing stronger scent compounds after dusk.',
  height: 0.62,
  palette: {
    baseColor: '#2d0610',
    midColor: '#7a152e',
    tipColor: '#b83c59',
    subsurfaceColor: '#e04f6e',
    sheenColor: '#f2a2b3',
  },
  collider: {
    offset: [0.02, 0.56, 0.015],
    radius: 0.14,
  },
  inspectPose: {
    cameraOffset: [0.22, 0.72, 0.34],
    targetOffset: [0.02, 0.58, 0.015],
  },
  glbPath: '/models/flowers/rose_hero.glb',
  buildGeometry: (lod: FlowerLodLevel) => {
    const rng = createRng(1402);

    const petalCount = lod === 0 ? 34 : lod === 1 ? 14 : 7;
    const uSegs = lod === 0 ? 9 : lod === 1 ? 6 : 4;
    const vSegs = lod === 0 ? 10 : lod === 1 ? 6 : 4;

    const bloomOrigin = new THREE.Vector3(0.02, 0.56, 0.015);
    const petalParts: MergePart[] = [];

    for (let i = 0; i < petalCount; i++) {
      const t = i / Math.max(1, petalCount - 1); // 0 = innermost core, 1 = outermost
      const yaw = i * GOLDEN_ANGLE + (rng() - 0.5) * 0.18;

      // Tilt opens progressively from tight spiral bud (0.14 rad) to cupped outer petals (1.06 rad)
      const tiltAngle = THREE.MathUtils.lerp(0.14, 1.06, Math.pow(t, 0.88)) + (rng() - 0.5) * 0.05;
      const radialOffset = THREE.MathUtils.lerp(0.004, 0.022, t);
      const baseY = bloomOrigin.y + 0.024 - t * 0.018;

      const width = THREE.MathUtils.lerp(0.038, 0.092, Math.pow(t, 0.68)) * (0.94 + rng() * 0.12);
      const height = THREE.MathUtils.lerp(0.062, 0.084, Math.sin(t * Math.PI * 0.65)) * (0.94 + rng() * 0.12);
      const cupDepth = THREE.MathUtils.lerp(0.018, 0.026, 1 - t * 0.4);
      const reflexCurl = THREE.MathUtils.lerp(0.002, 0.022, Math.pow(t, 1.5));
      const ruffleAmp = THREE.MathUtils.lerp(0.0004, 0.0022, t);
      const innerAo = THREE.MathUtils.lerp(0.45, 0.78, t);
      const seed = rng();

      const pGeo = buildRosePetalGeometry({
        width,
        height,
        cupDepth,
        reflexCurl,
        tiltAngle,
        radialOffset,
        baseY,
        yaw,
        ruffleAmp,
        seed,
        uSegs,
        vSegs,
        innerAo,
      });

      pGeo.translate(bloomOrigin.x, 0, bloomOrigin.z);
      const finalPetalGeo = lod === 0 ? solidifyPetalGeometry(pGeo, 0.0014) : pGeo;
      petalParts.push({ geo: finalPetalGeo, petalSeed: seed });
    }

    // Complete reproductive center: central pistils/carpels + 14 stamens (filaments + anther heads)
    if (lod === 0) {
      for (let pi = 0; pi < 5; pi++) {
        const pAng = (pi / 5) * Math.PI * 2 + rng() * 0.2;
        const pr = 0.0018;
        const pistil = new THREE.CylinderGeometry(0.0008, 0.0011, 0.014, 4);
        pistil.translate(
          bloomOrigin.x + Math.sin(pAng) * pr,
          bloomOrigin.y + 0.018,
          bloomOrigin.z + Math.cos(pAng) * pr,
        );
        petalParts.push({
          geo: tagReproductiveGeometry(pistil, '#a8b867'),
          petalSeed: 0.5,
        });
      }

      for (let st = 0; st < 14; st++) {
        const angle = (st / 14) * Math.PI * 2 + rng() * 0.35;
        const r = 0.0045 + rng() * 0.0065;
        const sx = bloomOrigin.x + Math.sin(angle) * r;
        const sz = bloomOrigin.z + Math.cos(angle) * r;
        const sy = bloomOrigin.y + 0.018 + rng() * 0.006;

        const filament = new THREE.CylinderGeometry(0.0005, 0.0007, 0.012, 4);
        filament.translate(sx, sy - 0.005, sz);
        petalParts.push({
          geo: tagReproductiveGeometry(filament, '#c77f28'),
          petalSeed: 0.5,
        });

        const anther = new THREE.SphereGeometry(0.0016, 5, 4);
        anther.scale(0.85, 1.35, 0.85);
        anther.translate(sx, sy + 0.002, sz);
        petalParts.push({
          geo: tagReproductiveGeometry(anther, '#e0a42b'),
          petalSeed: rng(),
        });
      }
    }

    const petals = mergeFlowerParts(petalParts, true);

    // Foliage: Stem, thorns, receptacle, 5 sepals, and compound serrated leaves
    const foliageParts: MergePart[] = [];
    const stemBaseCol = new THREE.Color('#182a1a');
    const stemTopCol = new THREE.Color('#274229');
    const leafCol = new THREE.Color('#223c25');
    const leafTipCol = new THREE.Color('#2e4d30');

    const stemCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(-0.012, 0.18, 0.008),
      new THREE.Vector3(0.016, 0.38, -0.006),
      new THREE.Vector3(bloomOrigin.x, bloomOrigin.y - 0.015, bloomOrigin.z),
    ]);

    const stemGeo = createTaperedStem(
      stemCurve,
      0.0075,
      0.0052,
      lod === 0 ? 8 : 6,
      lod === 0 ? 18 : 10,
      stemBaseCol,
      stemTopCol,
    );
    foliageParts.push({ geo: stemGeo });

    // Receptacle (rose hip)
    const recGeo = buildReceptacle(lod === 0 ? 12 : 8, stemTopCol, new THREE.Color('#2b482c'));
    recGeo.translate(bloomOrigin.x, bloomOrigin.y - 0.018, bloomOrigin.z);
    foliageParts.push({ geo: recGeo });

    // 5 Green Sepals
    const sepalCount = lod === 2 ? 3 : 5;
    for (let s = 0; s < sepalCount; s++) {
      const angle = (s / sepalCount) * Math.PI * 2 + 0.3;
      const sepGeo = buildSepal(0.048, 0.016, lod === 0 ? 5 : 3, stemTopCol);
      sepGeo.rotateX(0.45);
      sepGeo.rotateY(angle);
      sepGeo.translate(
        bloomOrigin.x + Math.sin(angle) * 0.01,
        bloomOrigin.y + 0.004,
        bloomOrigin.z + Math.cos(angle) * 0.01,
      );
      foliageParts.push({ geo: sepGeo });
    }

    // Compound rose leaves along stem
    const leafNodes = lod === 0 ? [0.34, 0.56, 0.74] : lod === 1 ? [0.38, 0.68] : [0.55];
    leafNodes.forEach((tNode, idx) => {
      const nodePt = stemCurve.getPointAt(tNode);
      const yaw = idx * 2.15 + 0.7;
      const scale = 1.0 - idx * 0.14;

      // Terminal leaflet
      const termGeo = createLeafBlade(
        0.095 * scale,
        0.052 * scale,
        lod === 0 ? 6 : 4,
        lod === 0 ? 0.0022 : 0,
        leafCol,
        leafTipCol,
      );
      termGeo.rotateX(0.28);
      termGeo.translate(0, 0, 0.028 * scale);
      termGeo.rotateY(yaw);
      termGeo.translate(nodePt.x, nodePt.y, nodePt.z);
      foliageParts.push({ geo: termGeo });

      // Lateral pair of leaflets (Hero & Mid LOD) — add subtle bite mark / discoloration on lowest node
      if (lod < 2) {
        for (const side of [-1, 1]) {
          const latGeo = createLeafBlade(
            0.068 * scale,
            0.038 * scale,
            lod === 0 ? 5 : 3,
            lod === 0 ? 0.0018 : 0,
            leafCol,
            leafTipCol,
          );
          if (lod === 0 && idx === 0 && side === 1) {
            // Small organic bite notch + subtle yellowing discoloration on one lower leaflet
            const lPos = latGeo.attributes.position as THREE.BufferAttribute;
            const lCol = latGeo.attributes.color as THREE.BufferAttribute;
            for (let vi = 0; vi < lPos.count; vi++) {
              const lx = lPos.getX(vi);
              const lz = lPos.getZ(vi);
              if (lx > 0.008 && lz > 0.024 && lz < 0.044) {
                lPos.setX(vi, lx * 0.55);
                lCol.setXYZ(vi, lCol.getX(vi) * 1.45, lCol.getY(vi) * 1.25, lCol.getZ(vi) * 0.65);
              }
            }
            latGeo.computeVertexNormals();
          }
          latGeo.rotateX(0.32);
          latGeo.rotateY(side * 0.95);
          latGeo.translate(side * 0.006, 0, 0.022 * scale);
          latGeo.rotateY(yaw);
          latGeo.translate(nodePt.x, nodePt.y, nodePt.z);
          foliageParts.push({ geo: latGeo });
        }
      }
    });

    // Subtle reddish-green stem thorns (Hero LOD only)
    if (lod === 0) {
      for (let th = 0; th < 6; th++) {
        const t = 0.18 + th * 0.11;
        const pt = stemCurve.getPointAt(t);
        const thornGeo = new THREE.ConeGeometry(0.0026, 0.012, 5);
        thornGeo.rotateX(Math.PI * 0.58);
        thornGeo.rotateY(th * 2.35);
        thornGeo.translate(pt.x, pt.y, pt.z);
        const pos = thornGeo.attributes.position as THREE.BufferAttribute;
        const cols = new Float32Array(pos.count * 3);
        for (let k = 0; k < pos.count; k++) {
          cols[k * 3] = 0.42;
          cols[k * 3 + 1] = 0.19;
          cols[k * 3 + 2] = 0.15;
        }
        thornGeo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
        foliageParts.push({ geo: thornGeo });
      }
    }

    const foliage = mergeFlowerParts(foliageParts, false);
    return { petals, foliage };
  },
};
