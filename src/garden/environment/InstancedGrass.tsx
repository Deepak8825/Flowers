'use client';

import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useGardenStore } from '@/stores/useGardenStore';
import { TIER_BUDGETS } from '@/systems/qualityTier';
import { createRng } from '@/utils/noise';
import { getTerrainHeight, MOON_DIRECTION } from './terrainMath';
import { getGrassDensity } from '../gardenLayout';
import { globalWindUniforms } from '../shaders/windUniforms';
import { HERO_PLACEMENTS } from '../flowers/HeroFlowers';

interface BladeSpec {
  name: string;
  width: number;
  height: number;
  curve: number;
  twist: number;
  sCurve: number;
  weight: number;
}

const BLADE_SPECS: BladeSpec[] = [
  { name: 'turf', width: 0.018, height: 0.12, curve: 0.05, twist: 0.18, sCurve: 0.0, weight: 0.22 },
  { name: 'sedge', width: 0.025, height: 0.20, curve: 0.09, twist: 0.42, sCurve: 0.0, weight: 0.22 },
  { name: 'meadow', width: 0.036, height: 0.29, curve: 0.16, twist: -0.2, sCurve: 0.0, weight: 0.22 },
  { name: 'fescue', width: 0.022, height: 0.37, curve: 0.12, twist: 0.25, sCurve: 0.0, weight: 0.18 },
  { name: 'reed', width: 0.028, height: 0.48, curve: 0.14, twist: 0.15, sCurve: 0.06, weight: 0.10 },
  { name: 'plume', width: 0.030, height: 0.56, curve: 0.18, twist: -0.3, sCurve: 0.08, weight: 0.06 },
];

const GRASS_PALETTE = [
  new THREE.Color('#142216'), // deep olive-slate
  new THREE.Color('#1f3320'), // moonlit sage-moss
  new THREE.Color('#121d1a'), // cool spruce shadow
  new THREE.Color('#283420'), // muted dry-tip olive
  new THREE.Color('#192e1e'), // rich fern green
  new THREE.Color('#1b2b28'), // blue-spruce nocturnal
];

function createBladeGeometry(spec: BladeSpec, segments: number): THREE.BufferGeometry {
  const rows = segments + 1;
  const positions = new Float32Array(rows * 2 * 3);
  const normals = new Float32Array(rows * 2 * 3);
  const uvs = new Float32Array(rows * 2 * 2);
  const indices: number[] = [];

  for (let i = 0; i < rows; i++) {
    const t = i / segments;
    const y = t * spec.height;
    // Taper width smoothly to a fine tip
    const halfW = spec.width * 0.5 * Math.pow(1 - t, 0.78);
    // Natural arch + optional S-curve
    const bendZ = spec.curve * t * t + spec.sCurve * Math.sin(t * Math.PI * 1.5);
    const angle = spec.twist * t;
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);

    // Left & right vertices
    const lx = -halfW * cosA;
    const lz = bendZ - halfW * sinA;
    const rx = halfW * cosA;
    const rz = bendZ + halfW * sinA;

    const vIdx = i * 2;
    positions[vIdx * 3] = lx;
    positions[vIdx * 3 + 1] = y;
    positions[vIdx * 3 + 2] = lz;

    positions[(vIdx + 1) * 3] = rx;
    positions[(vIdx + 1) * 3 + 1] = y;
    positions[(vIdx + 1) * 3 + 2] = rz;

    // Approximate upward-tilted normal for soft moonlight shading
    const nx = -sinA * 0.25;
    const ny = 0.35 + t * 0.35;
    const nz = cosA * 0.85;
    const inv = 1 / Math.hypot(nx, ny, nz);

    normals[vIdx * 3] = nx * inv;
    normals[vIdx * 3 + 1] = ny * inv;
    normals[vIdx * 3 + 2] = nz * inv;

    normals[(vIdx + 1) * 3] = nx * inv;
    normals[(vIdx + 1) * 3 + 1] = ny * inv;
    normals[(vIdx + 1) * 3 + 2] = nz * inv;

    uvs[vIdx * 2] = 0;
    uvs[vIdx * 2 + 1] = t;
    uvs[(vIdx + 1) * 2] = 1;
    uvs[(vIdx + 1) * 2 + 1] = t;

    if (i < segments) {
      const a = vIdx;
      const b = vIdx + 1;
      const c = vIdx + 2;
      const d = vIdx + 3;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

function createGrassMaterial(): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    roughness: 0.72,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });

  const moonDir = new THREE.Vector3(MOON_DIRECTION.x, MOON_DIRECTION.y, MOON_DIRECTION.z).normalize();

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = globalWindUniforms.uTime;
    shader.uniforms.uWindStrength = globalWindUniforms.uWindStrength;
    shader.uniforms.uWindDir = globalWindUniforms.uWindDir;
    shader.uniforms.uGust = globalWindUniforms.uGust;
    shader.uniforms.uMoonDir = { value: moonDir };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute vec3 aBladeData; // x: phase, y: flex, z: unused
        uniform float uTime;
        uniform float uWindStrength;
        uniform vec2 uWindDir;
        uniform float uGust;
        varying float vBladeT;
        varying vec3 vGrassWorldPos;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vBladeT = uv.y;

        // World anchor of this instance
        vec4 instWorld = vec4(0.0, 0.0, 0.0, 1.0);
        #ifdef USE_INSTANCING
          instWorld = instanceMatrix * instWorld;
        #endif
        instWorld = modelMatrix * instWorld;

        // Distance-based LOD fade/taper beyond 11.5m from camera
        float camDist = distance(cameraPosition.xz, instWorld.xz);
        float lodScale = 1.0 - smoothstep(11.5, 16.5, camDist);
        transformed *= lodScale;

        // Traveling wind wave + individual blade phase & flutter
        float spatialWave = dot(instWorld.xz, uWindDir) * 0.55 - uTime * 1.45;
        float crossWave = dot(instWorld.xz, vec2(-uWindDir.y, uWindDir.x)) * 0.35 - uTime * 0.9;
        float primarySway = sin(spatialWave + aBladeData.x) * (0.65 + 0.55 * uGust);
        float flutter = sin(uTime * 3.1 + aBladeData.x * 2.7 + crossWave) * 0.18;

        float bendWeight = pow(uv.y, 1.65) * uWindStrength * aBladeData.y * lodScale;
        float disp = (primarySway + flutter + 0.25 * uGust) * bendWeight * 0.14;

        transformed.x += uWindDir.x * disp;
        transformed.z += uWindDir.y * disp;
        transformed.y -= abs(disp) * 0.22 * uv.y;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vGrassWorldPos = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 uMoonDir;
        varying float vBladeT;
        varying vec3 vGrassWorldPos;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        // Root-to-tip ambient occlusion & subtle tip lightness
        float rootAo = mix(0.36, 1.18, smoothstep(0.0, 0.85, vBladeT));
        diffuseColor.rgb *= rootAo;`,
      )
      .replace(
        '#include <dithering_fragment>',
        `// Subtle moonlit translucency on upper blade tips
        vec3 viewDirW = normalize(cameraPosition - vGrassWorldPos);
        float backLight = pow(max(0.0, dot(-viewDirW, uMoonDir)), 3.0);
        gl_FragColor.rgb += vec3(0.11, 0.19, 0.14) * backLight * vBladeT * 0.55;

        // Shared low-lying height-fog term
        float groundMist = smoothstep(0.4, -0.12, vGrassWorldPos.y) * 0.12;
        gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.055, 0.095, 0.175), groundMist);
        #include <dithering_fragment>`,
      );
  };

  mat.customProgramCacheKey = () => 'instanced-grass-wind-v1';
  return mat;
}

interface Placement {
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
  tiltX: number;
  tiltZ: number;
  phase: number;
  flex: number;
  color: THREE.Color;
}

export function InstancedGrass() {
  const activeTier = useGardenStore((s) => s.activeTier);
  const budget = TIER_BUDGETS[activeTier];
  const segments = activeTier === 'low' ? 3 : 5;

  const material = useMemo(() => createGrassMaterial(), []);

  const variantData = useMemo(() => {
    const rng = createRng(4049);
    const total = budget.grassCount;

    // Generate deterministic, clumped, path-clearing placements
    const placementsByVariant: Placement[][] = BLADE_SPECS.map(() => []);

    let attempts = 0;
    const maxAttempts = total * 8;
    let placed = 0;

    while (placed < total && attempts < maxAttempts) {
      attempts++;
      const angle = rng() * Math.PI * 2;
      // Bias slightly toward mid-garden (0.5m .. 11.5m)
      const r = Math.sqrt(rng()) * 11.8;
      const x = Math.cos(angle) * r;
      const z = Math.sin(angle) * r;

      const density = getGrassDensity(x, z);
      if (density <= 0 || rng() > density) continue;

      // Keep hero flower stems & basal leaves unobstructed
      let nearHero = false;
      for (const h of HERO_PLACEMENTS) {
        if ((x - h.x) * (x - h.x) + (z - h.z) * (z - h.z) < 0.22 * 0.22) {
          nearHero = true;
          break;
        }
      }
      if (nearHero) continue;

      // Pick variant by weight, biasing taller reeds/plumes toward outer background
      const pick = rng();
      let acc = 0;
      let vIdx = 0;
      for (let i = 0; i < BLADE_SPECS.length; i++) {
        acc += BLADE_SPECS[i].weight;
        if (pick <= acc) {
          vIdx = i;
          break;
        }
      }
      if (r < 3.8 && vIdx >= 4) {
        vIdx = Math.floor(rng() * 3); // Keep foreground & inner beds lower
      }

      const y = getTerrainHeight(x, z) - 0.015;
      const baseColor = GRASS_PALETTE[Math.floor(rng() * GRASS_PALETTE.length)].clone();
      const tint = 0.85 + rng() * 0.32;
      baseColor.multiplyScalar(tint);

      placementsByVariant[vIdx].push({
        x,
        y,
        z,
        yaw: rng() * Math.PI * 2,
        scale: 0.78 + rng() * 0.52,
        tiltX: (rng() - 0.5) * 0.22,
        tiltZ: (rng() - 0.5) * 0.22,
        phase: rng() * Math.PI * 2,
        flex: 0.75 + rng() * 0.5,
        color: baseColor,
      });
      placed++;
    }

    return BLADE_SPECS.map((spec, idx) => {
      const geo = createBladeGeometry(spec, segments);
      const list = placementsByVariant[idx];
      const count = list.length;

      const mesh = new THREE.InstancedMesh(geo, material, Math.max(1, count));
      mesh.count = count;
      mesh.receiveShadow = true;
      mesh.castShadow = false;
      mesh.frustumCulled = false;

      const dummy = new THREE.Object3D();
      const bladeData = new Float32Array(Math.max(1, count) * 3);

      for (let i = 0; i < count; i++) {
        const p = list[i];
        dummy.position.set(p.x, p.y, p.z);
        dummy.rotation.set(p.tiltX, p.yaw, p.tiltZ);
        dummy.scale.setScalar(p.scale);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        mesh.setColorAt(i, p.color);

        bladeData[i * 3] = p.phase;
        bladeData[i * 3 + 1] = p.flex;
        bladeData[i * 3 + 2] = 1.0;
      }

      geo.setAttribute('aBladeData', new THREE.InstancedBufferAttribute(bladeData, 3));
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;

      return { spec, geo, mesh };
    });
  }, [budget.grassCount, segments, material]);

  useEffect(() => {
    return () => {
      variantData.forEach((v) => {
        v.geo.dispose();
        v.mesh.dispose();
      });
    };
  }, [variantData]);

  useEffect(() => {
    return () => {
      material.dispose();
    };
  }, [material]);

  return (
    <group name="instanced-grass">
      {variantData.map((v) => (
        <primitive key={v.spec.name} object={v.mesh} />
      ))}
    </group>
  );
}
