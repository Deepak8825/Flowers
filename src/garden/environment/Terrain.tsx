'use client';

import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { getTerrainHeight } from './terrainMath';
import { useGardenStore } from '@/stores/useGardenStore';
import { createRng, fbm2D } from '@/utils/noise';

function hashPeriodic(ix: number, iy: number, period: number, seed: number): number {
  const px = ((ix % period) + period) % period;
  const py = ((iy % period) + period) % period;
  let n = Math.imul(px, 374761393) + Math.imul(py, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function tileableNoise(u: number, v: number, period: number, seed: number): number {
  const x = u * period;
  const y = v * period;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);

  const a = hashPeriodic(ix, iy, period, seed);
  const b = hashPeriodic(ix + 1, iy, period, seed);
  const c = hashPeriodic(ix, iy + 1, period, seed);
  const d = hashPeriodic(ix + 1, iy + 1, period, seed);

  return (a + (b - a) * sx) + ((c + (d - c) * sx) - (a + (b - a) * sx)) * sy;
}

function tileableFbm(u: number, v: number, basePeriod: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let period = basePeriod;
  for (let i = 0; i < octaves; i++) {
    sum += amp * tileableNoise(u, v, period, seed + i * 53);
    norm += amp;
    amp *= 0.5;
    period *= 2;
  }
  return sum / norm;
}

function createProceduralGroundMaps(size = 256) {
  const heightField = new Float32Array(size * size);
  const colorData = new Uint8Array(size * size * 4);
  const normalData = new Uint8Array(size * size * 4);
  const roughData = new Uint8Array(size * size * 4);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const macro = tileableFbm(u, v, 6, 4, 101);
      const micro = tileableFbm(u, v, 24, 3, 307);
      const mossMask = THREE.MathUtils.smoothstep(macro, 0.44, 0.68);
      const h = macro * 0.6 + micro * 0.4;
      heightField[y * size + x] = h;

      // Rich nocturnal garden loam + damp moss
      const loamR = 22 + micro * 12;
      const loamG = 24 + micro * 11;
      const loamB = 20 + micro * 8;

      const mossR = 24 + micro * 10;
      const mossG = 40 + micro * 16;
      const mossB = 25 + micro * 9;

      const r = THREE.MathUtils.lerp(loamR, mossR, mossMask);
      const g = THREE.MathUtils.lerp(loamG, mossG, mossMask);
      const b = THREE.MathUtils.lerp(loamB, mossB, mossMask);

      const idx = (y * size + x) * 4;
      colorData[idx] = Math.round(r);
      colorData[idx + 1] = Math.round(g);
      colorData[idx + 2] = Math.round(b);
      colorData[idx + 3] = 255;

      // Roughness: damper moss slightly less matte than dry soil
      const rough = THREE.MathUtils.clamp(0.92 - mossMask * 0.14 - (micro - 0.5) * 0.1, 0.7, 0.96);
      const roughByte = Math.round(rough * 255);
      roughData[idx] = roughByte;
      roughData[idx + 1] = roughByte;
      roughData[idx + 2] = roughByte;
      roughData[idx + 3] = 255;
    }
  }

  // Sobel / central difference normal map
  const strength = 2.6;
  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;

      const dX = (heightField[y * size + xp] - heightField[y * size + xm]) * strength;
      const dY = (heightField[yp * size + x] - heightField[ym * size + x]) * strength;
      const invLen = 1 / Math.sqrt(dX * dX + dY * dY + 1);

      const nx = -dX * invLen;
      const ny = -dY * invLen;
      const nz = invLen;

      const idx = (y * size + x) * 4;
      normalData[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      normalData[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      normalData[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      normalData[idx + 3] = 255;
    }
  }

  const configure = (tex: THREE.DataTexture, isSrgb: boolean) => {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(10, 10);
    tex.anisotropy = 4;
    tex.colorSpace = isSrgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.needsUpdate = true;
    return tex;
  };

  const map = configure(new THREE.DataTexture(colorData, size, size, THREE.RGBAFormat), true);
  const normalMap = configure(new THREE.DataTexture(normalData, size, size, THREE.RGBAFormat), false);
  const roughnessMap = configure(new THREE.DataTexture(roughData, size, size, THREE.RGBAFormat), false);

  return { map, normalMap, roughnessMap };
}

interface GardenRock {
  position: [number, number, number];
  scale: [number, number, number];
  rotation: [number, number, number];
}

const GARDEN_ROCKS: GardenRock[] = (() => {
  const rng = createRng(909);
  const coords: Array<[number, number, number]> = [
    [-2.8, 2.2, 0.42],
    [3.4, -1.9, 0.36],
    [-4.6, -3.4, 0.52],
    [1.9, 4.1, 0.32],
    [5.2, 2.7, 0.48],
  ];
  return coords.map(([x, z, baseScale]) => {
    const y = getTerrainHeight(x, z) - baseScale * 0.28;
    return {
      position: [x, y, z],
      scale: [baseScale * (1.1 + rng() * 0.4), baseScale * (0.65 + rng() * 0.25), baseScale * (0.9 + rng() * 0.4)],
      rotation: [rng() * 0.4, rng() * Math.PI * 2, rng() * 0.4],
    };
  });
})();

export function Terrain() {
  const activeTier = useGardenStore((s) => s.activeTier);
  const segments = activeTier === 'low' ? 72 : activeTier === 'medium' ? 104 : 128;
  const texSize = activeTier === 'low' ? 256 : 512;

  const textures = useMemo(() => createProceduralGroundMaps(texSize), [texSize]);

  const geometry = useMemo(() => {
    const geo = new THREE.PlaneGeometry(28, 28, segments, segments);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const y = getTerrainHeight(x, z);
      pos.setY(i, y);

      // Subtle organic tint variation (hollows slightly darker/cooler)
      const moisture = fbm2D(x * 0.22 + 5, z * 0.22 - 3, 2, 2.0, 0.5, 55);
      const heightShade = THREE.MathUtils.clamp(0.84 + y * 0.25 + (moisture - 0.5) * 0.16, 0.72, 1.08);
      colors[i * 3] = heightShade * 0.96;
      colors[i * 3 + 1] = heightShade;
      colors[i * 3 + 2] = heightShade * 0.98;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    return geo;
  }, [segments]);

  const groundMaterial = useMemo(() => {
    const mat = new THREE.MeshStandardMaterial({
      map: textures.map,
      normalMap: textures.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: textures.roughnessMap,
      roughness: 1.0,
      metalness: 0.02,
      vertexColors: true,
    });

    // Subtle low-lying height-fog term in shared ground shader
    mat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          varying vec3 vTerrainWorldPos;`,
        )
        .replace(
          '#include <worldpos_vertex>',
          `#include <worldpos_vertex>
          vTerrainWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          varying vec3 vTerrainWorldPos;`,
        )
        .replace(
          '#include <dithering_fragment>',
          `float groundMist = smoothstep(0.45, -0.15, vTerrainWorldPos.y) * 0.14;
          gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.055, 0.095, 0.175), groundMist);
          #include <dithering_fragment>`,
        );
    };
    mat.customProgramCacheKey = () => 'terrain-height-mist-v1';
    return mat;
  }, [textures]);

  const rockMaterial = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#252b33',
        normalMap: textures.normalMap,
        normalScale: new THREE.Vector2(0.5, 0.5),
        roughness: 0.88,
        metalness: 0.05,
      }),
    [textures.normalMap],
  );

  useEffect(() => {
    return () => {
      geometry.dispose();
    };
  }, [geometry]);

  useEffect(() => {
    return () => {
      textures.map.dispose();
      textures.normalMap.dispose();
      textures.roughnessMap.dispose();
      groundMaterial.dispose();
      rockMaterial.dispose();
    };
  }, [textures, groundMaterial, rockMaterial]);

  return (
    <group name="garden-terrain">
      <mesh geometry={geometry} material={groundMaterial} receiveShadow />

      {GARDEN_ROCKS.map((rock, idx) => (
        <mesh
          key={idx}
          position={rock.position}
          scale={rock.scale}
          rotation={rock.rotation}
          material={rockMaterial}
          castShadow
          receiveShadow
        >
          <dodecahedronGeometry args={[1, 1]} />
        </mesh>
      ))}
    </group>
  );
}
