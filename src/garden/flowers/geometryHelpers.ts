import * as THREE from 'three';

export interface MergePart {
  geo: THREE.BufferGeometry;
  petalSeed?: number;
}

/**
 * Merges multiple BufferGeometries (which may have position, normal, uv, color, aPetalUv)
 * into a single indexed/non-indexed BufferGeometry for minimal draw calls.
 */
export function mergeFlowerParts(parts: MergePart[], includePetalAttrs: boolean): THREE.BufferGeometry {
  const nonIndexed = parts.map((p) => {
    const g = p.geo.index ? p.geo.toNonIndexed() : p.geo.clone();
    return { g, petalSeed: p.petalSeed ?? 0.5 };
  });

  let totalVerts = 0;
  for (const { g } of nonIndexed) {
    totalVerts += g.attributes.position.count;
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const colors = new Float32Array(totalVerts * 3);
  const petalUvs = includePetalAttrs ? new Float32Array(totalVerts * 2) : null;
  const petalSeeds = includePetalAttrs ? new Float32Array(totalVerts) : null;

  let offset = 0;
  for (const { g, petalSeed } of nonIndexed) {
    const pos = g.attributes.position as THREE.BufferAttribute;
    const norm = g.attributes.normal as THREE.BufferAttribute | undefined;
    const uv = g.attributes.uv as THREE.BufferAttribute | undefined;
    const col = g.attributes.color as THREE.BufferAttribute | undefined;
    const pUv = g.attributes.aPetalUv as THREE.BufferAttribute | undefined;

    for (let i = 0; i < pos.count; i++) {
      const idx = offset + i;
      positions[idx * 3] = pos.getX(i);
      positions[idx * 3 + 1] = pos.getY(i);
      positions[idx * 3 + 2] = pos.getZ(i);

      if (norm) {
        normals[idx * 3] = norm.getX(i);
        normals[idx * 3 + 1] = norm.getY(i);
        normals[idx * 3 + 2] = norm.getZ(i);
      } else {
        normals[idx * 3 + 1] = 1;
      }

      if (uv) {
        uvs[idx * 2] = uv.getX(i);
        uvs[idx * 2 + 1] = uv.getY(i);
      }

      if (col) {
        colors[idx * 3] = col.getX(i);
        colors[idx * 3 + 1] = col.getY(i);
        colors[idx * 3 + 2] = col.getZ(i);
      } else {
        colors[idx * 3] = 1;
        colors[idx * 3 + 1] = 1;
        colors[idx * 3 + 2] = 1;
      }

      if (petalUvs && petalSeeds) {
        if (pUv) {
          petalUvs[idx * 2] = pUv.getX(i);
          petalUvs[idx * 2 + 1] = pUv.getY(i);
        } else if (uv) {
          petalUvs[idx * 2] = uv.getX(i);
          petalUvs[idx * 2 + 1] = uv.getY(i);
        }
        petalSeeds[idx] = petalSeed;
      }
    }

    offset += pos.count;
    g.dispose();
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  out.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  if (petalUvs && petalSeeds) {
    out.setAttribute('aPetalUv', new THREE.BufferAttribute(petalUvs, 2));
    out.setAttribute('aPetalSeed', new THREE.BufferAttribute(petalSeeds, 1));
  }
  out.computeBoundingSphere();
  return out;
}

/**
 * Adds subtle physical thickness to a single-sheet petal BufferGeometry (for LOD 0 hero close-ups)
 * by offsetting a back shell along -normal. Keeps UV, aPetalUv, and vertex colors intact.
 */
export function solidifyPetalGeometry(geo: THREE.BufferGeometry, thickness = 0.0014): THREE.BufferGeometry {
  const base = geo.index ? geo.toNonIndexed() : geo.clone();
  const pos = base.attributes.position as THREE.BufferAttribute;
  const norm = base.attributes.normal as THREE.BufferAttribute;
  const uv = base.attributes.uv as THREE.BufferAttribute;
  const col = base.attributes.color as THREE.BufferAttribute;
  const pUv = base.attributes.aPetalUv as THREE.BufferAttribute | undefined;

  const count = pos.count;
  const outPos = new Float32Array(count * 2 * 3);
  const outNorm = new Float32Array(count * 2 * 3);
  const outUv = new Float32Array(count * 2 * 2);
  const outCol = new Float32Array(count * 2 * 3);
  const outPUv = pUv ? new Float32Array(count * 2 * 2) : null;

  const halfT = thickness * 0.5;

  // Front face (+halfT * normal)
  for (let i = 0; i < count; i++) {
    const nx = norm.getX(i);
    const ny = norm.getY(i);
    const nz = norm.getZ(i);

    outPos[i * 3] = pos.getX(i) + nx * halfT;
    outPos[i * 3 + 1] = pos.getY(i) + ny * halfT;
    outPos[i * 3 + 2] = pos.getZ(i) + nz * halfT;

    outNorm[i * 3] = nx;
    outNorm[i * 3 + 1] = ny;
    outNorm[i * 3 + 2] = nz;

    outUv[i * 2] = uv.getX(i);
    outUv[i * 2 + 1] = uv.getY(i);

    outCol[i * 3] = col.getX(i);
    outCol[i * 3 + 1] = col.getY(i);
    outCol[i * 3 + 2] = col.getZ(i);

    if (outPUv && pUv) {
      outPUv[i * 2] = pUv.getX(i);
      outPUv[i * 2 + 1] = pUv.getY(i);
    }
  }

  // Back face (-halfT * normal, reversed triangle winding)
  for (let i = 0; i < count; i += 3) {
    for (let k = 0; k < 3; k++) {
      const src = i + (k === 0 ? 0 : k === 1 ? 2 : 1);
      const dst = count + i + k;
      const nx = norm.getX(src);
      const ny = norm.getY(src);
      const nz = norm.getZ(src);

      outPos[dst * 3] = pos.getX(src) - nx * halfT;
      outPos[dst * 3 + 1] = pos.getY(src) - ny * halfT;
      outPos[dst * 3 + 2] = pos.getZ(src) - nz * halfT;

      outNorm[dst * 3] = -nx;
      outNorm[dst * 3 + 1] = -ny;
      outNorm[dst * 3 + 2] = -nz;

      outUv[dst * 2] = uv.getX(src);
      outUv[dst * 2 + 1] = uv.getY(src);

      outCol[dst * 3] = col.getX(src);
      outCol[dst * 3 + 1] = col.getY(src);
      outCol[dst * 3 + 2] = col.getZ(src);

      if (outPUv && pUv) {
        outPUv[dst * 2] = pUv.getX(src);
        outPUv[dst * 2 + 1] = pUv.getY(src);
      }
    }
  }

  base.dispose();
  geo.dispose();

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(outPos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(outNorm, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(outUv, 2));
  out.setAttribute('color', new THREE.BufferAttribute(outCol, 3));
  if (outPUv) {
    out.setAttribute('aPetalUv', new THREE.BufferAttribute(outPUv, 2));
  }
  return out;
}

/**
 * Creates a tapered organic stem along a 3D CatmullRomCurve3.
 */
export function createTaperedStem(
  curve: THREE.CatmullRomCurve3,
  rBase: number,
  rTop: number,
  radialSegs: number,
  tubularSegs: number,
  baseColor: THREE.Color,
  topColor: THREE.Color,
): THREE.BufferGeometry {
  const frames = curve.computeFrenetFrames(tubularSegs, false);
  const vertsPerRing = radialSegs + 1;
  const positions = new Float32Array((tubularSegs + 1) * vertsPerRing * 3);
  const normals = new Float32Array((tubularSegs + 1) * vertsPerRing * 3);
  const uvs = new Float32Array((tubularSegs + 1) * vertsPerRing * 2);
  const colors = new Float32Array((tubularSegs + 1) * vertsPerRing * 3);
  const indices: number[] = [];

  const pt = new THREE.Vector3();
  const norm = new THREE.Vector3();
  const c = new THREE.Color();

  for (let i = 0; i <= tubularSegs; i++) {
    const t = i / tubularSegs;
    curve.getPointAt(t, pt);
    const r = THREE.MathUtils.lerp(rBase, rTop, t);
    const N = frames.normals[i];
    const B = frames.binormals[i];
    c.copy(baseColor).lerp(topColor, t);

    for (let j = 0; j <= radialSegs; j++) {
      const theta = (j / radialSegs) * Math.PI * 2;
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);

      norm.set(
        cosT * N.x + sinT * B.x,
        cosT * N.y + sinT * B.y,
        cosT * N.z + sinT * B.z,
      ).normalize();

      const idx = i * vertsPerRing + j;
      positions[idx * 3] = pt.x + norm.x * r;
      positions[idx * 3 + 1] = pt.y + norm.y * r;
      positions[idx * 3 + 2] = pt.z + norm.z * r;

      normals[idx * 3] = norm.x;
      normals[idx * 3 + 1] = norm.y;
      normals[idx * 3 + 2] = norm.z;

      uvs[idx * 2] = j / radialSegs;
      uvs[idx * 2 + 1] = t;

      colors[idx * 3] = c.r;
      colors[idx * 3 + 1] = c.g;
      colors[idx * 3 + 2] = c.b;
    }

    if (i < tubularSegs) {
      for (let j = 0; j < radialSegs; j++) {
        const a = i * vertsPerRing + j;
        const b = (i + 1) * vertsPerRing + j;
        const d = (i + 1) * vertsPerRing + (j + 1);
        const e = i * vertsPerRing + (j + 1);
        indices.push(a, b, e, b, d, e);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setIndex(indices);
  return geo;
}

/**
 * Creates a midrib-folded, arching botanical leaf blade with optional serrated margin.
 */
export function createLeafBlade(
  length: number,
  maxWidth: number,
  segs: number,
  serrationAmp: number,
  baseColor: THREE.Color,
  tipColor: THREE.Color,
): THREE.BufferGeometry {
  const cols = 4; // left edge, left mid, midrib, right mid, right edge -> 5 verts
  const vertsPerRow = cols + 1;
  const rows = segs + 1;

  const positions = new Float32Array(rows * vertsPerRow * 3);
  const uvs = new Float32Array(rows * vertsPerRow * 2);
  const colors = new Float32Array(rows * vertsPerRow * 3);
  const indices: number[] = [];
  const c = new THREE.Color();

  for (let i = 0; i < rows; i++) {
    const v = i / segs;
    // Ovate leaf profile: narrow petiole base, widest at 38%, pointed apex
    const profile = Math.sin(Math.pow(v, 0.72) * Math.PI) * (1 - v * 0.15);
    const serration = serrationAmp > 0 ? Math.sin(v * Math.PI * 12) * serrationAmp * (1 - v) * v : 0;
    const halfW = maxWidth * 0.5 * profile + serration;

    const z = v * length;
    const archY = Math.sin(v * Math.PI * 0.85) * length * 0.16 - v * v * length * 0.22;
    c.copy(baseColor).lerp(tipColor, v);

    for (let j = 0; j < vertsPerRow; j++) {
      const u = j / cols; // 0..1
      const s = u * 2 - 1; // -1..1
      const x = s * halfW;
      // V-fold along midrib
      const foldY = Math.abs(s) * maxWidth * 0.16 * (1 - v * 0.4);

      const idx = i * vertsPerRow + j;
      positions[idx * 3] = x;
      positions[idx * 3 + 1] = archY + foldY;
      positions[idx * 3 + 2] = z;

      uvs[idx * 2] = u;
      uvs[idx * 2 + 1] = v;

      const midShade = 0.82 + Math.abs(s) * 0.18;
      colors[idx * 3] = c.r * midShade;
      colors[idx * 3 + 1] = c.g * midShade;
      colors[idx * 3 + 2] = c.b * midShade;
    }

    if (i < segs) {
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
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Tags a geometry as a reproductive organ (stamen, anther, stigma, disc floret)
 * using sentinel `aPetalUv.x = -1.0` so `petalMaterial` preserves its pure vertex color.
 */
export function tagReproductiveGeometry(
  geo: THREE.BufferGeometry,
  color: THREE.ColorRepresentation,
): THREE.BufferGeometry {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const count = pos.count;
  const col = new THREE.Color(color);
  const colors = new Float32Array(count * 3);
  const petalUvs = new Float32Array(count * 2);

  for (let i = 0; i < count; i++) {
    colors[i * 3] = col.r;
    colors[i * 3 + 1] = col.g;
    colors[i * 3 + 2] = col.b;
    petalUvs[i * 2] = -1.0;
    petalUvs[i * 2 + 1] = 0.0;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('aPetalUv', new THREE.BufferAttribute(petalUvs, 2));
  return geo;
}

/**
 * Builds an acuminate green sepal or involucral bract (phyllary) for flower undersides.
 */
export function createBractGeometry(
  width: number,
  length: number,
  curlOut: number,
  baseColor: THREE.Color,
  tipColor: THREE.Color,
  segs = 5,
): THREE.BufferGeometry {
  const cols = 2;
  const vertsPerRow = cols + 1;
  const rows = segs + 1;
  const positions = new Float32Array(rows * vertsPerRow * 3);
  const uvs = new Float32Array(rows * vertsPerRow * 2);
  const colors = new Float32Array(rows * vertsPerRow * 3);
  const indices: number[] = [];
  const c = new THREE.Color();

  for (let i = 0; i < rows; i++) {
    const v = i / segs;
    // Broad base tapering sharply to an acuminate point
    const halfW = width * 0.5 * (1.0 - Math.pow(v, 1.35)) * (0.85 + 0.3 * Math.sin(v * Math.PI));
    const y = v * length;
    const z = Math.pow(v, 1.7) * curlOut;
    c.copy(baseColor).lerp(tipColor, v);

    for (let j = 0; j < vertsPerRow; j++) {
      const u = j / cols;
      const s = u * 2 - 1;
      const idx = i * vertsPerRow + j;
      positions[idx * 3] = s * halfW;
      positions[idx * 3 + 1] = y;
      positions[idx * 3 + 2] = z - (1 - Math.abs(s)) * width * 0.12;
      uvs[idx * 2] = u;
      uvs[idx * 2 + 1] = v;
      colors[idx * 3] = c.r;
      colors[idx * 3 + 1] = c.g;
      colors[idx * 3 + 2] = c.b;
    }

    if (i < segs) {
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
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}
