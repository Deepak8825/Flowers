import * as THREE from 'three';
import { FlowerPalette } from './types';
import { globalWindUniforms } from '../shaders/windUniforms';
import { MOON_DIRECTION } from '../environment/terrainMath';

let cachedVeinMaps: { normalMap: THREE.DataTexture; roughnessMap: THREE.DataTexture } | null = null;

/**
 * Procedural radiating petal/leaf vein normal & roughness maps (generated once).
 */
export function getBotanicalVeinMaps() {
  if (cachedVeinMaps) return cachedVeinMaps;

  const size = 512;
  const height = new Float32Array(size * size);
  const normalData = new Uint8Array(size * size * 4);
  const roughData = new Uint8Array(size * size * 4);

  // Deterministic pseudo-random helper for micro-dew, crinkles & epidermal cell grain
  const hash2 = (x: number, y: number) => {
    const h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
    return h - Math.floor(h);
  };

  for (let y = 0; y < size; y++) {
    const v = y / (size - 1); // 0 = base/claw, 1 = tip/margin
    for (let x = 0; x < size; x++) {
      const u = x / (size - 1);
      const cx = u - 0.5;

      // Radiating longitudinal primary + secondary veins from petal claw
      const fanAngle = cx / (0.30 + v * 0.70);
      const primaryVeins = Math.pow(Math.abs(Math.sin(fanAngle * Math.PI * 8.0)), 4.0);
      const secondaryVeins = Math.pow(Math.abs(Math.sin(fanAngle * Math.PI * 24.0)), 6.0) * 0.35;
      // Subtle organic crinkles/folds near upper margin
      const crinkle = Math.sin(u * 29.0 + Math.sin(v * 14.0) * 1.4) * Math.pow(v, 1.8) * 0.14;
      // Fine velvety epidermal papillae cell grain
      const cellGrain = (hash2(x, y) - 0.5) * 0.11;

      // Micro-dewdrop domes on upper petal/leaf surface (v in 0.22..0.90)
      const cellX = Math.floor(u * 24);
      const cellY = Math.floor(v * 24);
      const dropSeed = hash2(cellX + 11.3, cellY + 7.1);
      let dewHeight = 0;
      let isDew = 0;
      if (dropSeed > 0.91 && v > 0.22 && v < 0.90) {
        const dx = (u * 24 - (cellX + 0.5)) * 2.0;
        const dy = (v * 24 - (cellY + 0.5)) * 2.0;
        const d2 = dx * dx + dy * dy;
        const r2 = 0.30;
        if (d2 < r2) {
          dewHeight = Math.sqrt(1.0 - d2 / r2) * 0.92;
          isDew = 1;
        }
      }

      const fade = (1.0 - Math.pow(v, 3.0) * 0.55) * (0.3 + 0.7 * Math.sin(v * Math.PI));
      const h = (primaryVeins * 0.45 + secondaryVeins * 0.24 + crinkle + cellGrain) * fade + dewHeight;
      height[y * size + x] = h;

      // Channel G = roughness (Three.js MeshPhysicalMaterial reads .g of roughnessMap)
      // Channel R = botanical thickness (thick claw/midrib -> thin translucent edge)
      // Channel B = dewdrop mask (1.0 on dew droplets, 0.0 elsewhere)
      const baseRough = THREE.MathUtils.clamp(
        0.64 - primaryVeins * 0.14 - secondaryVeins * 0.06 + (1.0 - v) * 0.08 + cellGrain * 0.35,
        0.36,
        0.78,
      );
      const rough = isDew ? 0.06 : baseRough;
      const thickness = THREE.MathUtils.clamp(
        (1.0 - Math.pow(v, 0.82) * 0.76) * (0.8 + 0.2 * primaryVeins) * (1.0 - Math.abs(cx) * 0.45),
        0.16,
        0.96,
      );

      const idx = (y * size + x) * 4;
      roughData[idx] = Math.round(thickness * 255);
      roughData[idx + 1] = Math.round(rough * 255);
      roughData[idx + 2] = isDew ? 255 : 0;
      roughData[idx + 3] = 255;
    }
  }

  const strength = 1.25;
  for (let y = 0; y < size; y++) {
    const ym = Math.max(0, y - 1);
    const yp = Math.min(size - 1, y + 1);
    for (let x = 0; x < size; x++) {
      const xm = Math.max(0, x - 1);
      const xp = Math.min(size - 1, x + 1);

      const dX = (height[y * size + xp] - height[y * size + xm]) * strength;
      const dY = (height[yp * size + x] - height[ym * size + x]) * strength;
      const inv = 1 / Math.sqrt(dX * dX + dY * dY + 1);

      const idx = (y * size + x) * 4;
      normalData[idx] = Math.round((-dX * inv * 0.5 + 0.5) * 255);
      normalData[idx + 1] = Math.round((-dY * inv * 0.5 + 0.5) * 255);
      normalData[idx + 2] = Math.round((inv * 0.5 + 0.5) * 255);
      normalData[idx + 3] = 255;
    }
  }

  const normalMap = new THREE.DataTexture(normalData, size, size, THREE.RGBAFormat);
  normalMap.colorSpace = THREE.NoColorSpace;
  normalMap.generateMipmaps = true;
  normalMap.minFilter = THREE.LinearMipmapLinearFilter;
  normalMap.magFilter = THREE.LinearFilter;
  normalMap.anisotropy = 4;
  normalMap.needsUpdate = true;

  const roughnessMap = new THREE.DataTexture(roughData, size, size, THREE.RGBAFormat);
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.generateMipmaps = true;
  roughnessMap.minFilter = THREE.LinearMipmapLinearFilter;
  roughnessMap.magFilter = THREE.LinearFilter;
  roughnessMap.anisotropy = 4;
  roughnessMap.needsUpdate = true;

  cachedVeinMaps = { normalMap, roughnessMap };
  return cachedVeinMaps;
}

export interface PetalMaterialHandle {
  material: THREE.MeshPhysicalMaterial;
  uniforms: {
    uSelectGlow: { value: number };
  };
}

export function createPetalMaterial(
  palette: FlowerPalette,
  plantHeight: number,
  cacheId: string,
  enableDew = true,
): PetalMaterialHandle {
  const { normalMap, roughnessMap } = getBotanicalVeinMaps();
  const moonDir = new THREE.Vector3(MOON_DIRECTION.x, MOON_DIRECTION.y, MOON_DIRECTION.z).normalize();

  const uSelectGlow = { value: 0.0 };

  const material = new THREE.MeshPhysicalMaterial({
    color: '#ffffff',
    roughness: 0.96, // modulated by roughnessMap.g (~0.35-0.75, 0.06 on dew)
    roughnessMap,
    normalMap,
    normalScale: new THREE.Vector2(0.28, 0.28),
    metalness: 0.0,
    sheen: 0.88,
    sheenRoughness: 0.42,
    sheenColor: new THREE.Color(palette.sheenColor),
    clearcoat: enableDew ? 0.22 : 0.0,
    clearcoatRoughness: enableDew ? 0.26 : 0.5,
    side: THREE.DoubleSide,
    vertexColors: true,
  });

  const baseCol = new THREE.Color(palette.baseColor);
  const midCol = new THREE.Color(palette.midColor);
  const tipCol = new THREE.Color(palette.tipColor);
  const sssCol = new THREE.Color(palette.subsurfaceColor);

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = globalWindUniforms.uTime;
    shader.uniforms.uWindStrength = globalWindUniforms.uWindStrength;
    shader.uniforms.uWindDir = globalWindUniforms.uWindDir;
    shader.uniforms.uGust = globalWindUniforms.uGust;
    shader.uniforms.uMoonDir = { value: moonDir };
    shader.uniforms.uPlantHeight = { value: Math.max(0.2, plantHeight) };
    shader.uniforms.uBaseColor = { value: baseCol };
    shader.uniforms.uMidColor = { value: midCol };
    shader.uniforms.uTipColor = { value: tipCol };
    shader.uniforms.uSssColor = { value: sssCol };
    shader.uniforms.uSelectGlow = uSelectGlow;
    shader.uniforms.uDewEnabled = { value: enableDew ? 1.0 : 0.0 };
    shader.uniforms.uDetailMap = { value: roughnessMap };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute vec2 aPetalUv;
        attribute float aPetalSeed;
        uniform float uTime;
        uniform float uWindStrength;
        uniform vec2 uWindDir;
        uniform float uGust;
        uniform float uPlantHeight;
        varying vec2 vPetalUv;
        varying float vPetalSeed;
        varying vec3 vFlowerWorldPos;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vPetalUv = aPetalUv;
        vPetalSeed = aPetalSeed;

        vec4 worldOrigin = modelMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        #ifdef USE_INSTANCING
          worldOrigin = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        #endif

        float hNorm = clamp(position.y / uPlantHeight, 0.0, 1.15);
        float plantPhase = worldOrigin.x * 0.65 + worldOrigin.z * 0.45;
        float swayWave = sin(uTime * 1.25 + plantPhase) * (0.65 + 0.55 * uGust);
        float crossWave = cos(uTime * 1.95 + plantPhase * 1.37) * 0.28;
        float stemBend = pow(hNorm, 1.72) * uWindStrength * 0.048;

        transformed.x += (uWindDir.x * swayWave - uWindDir.y * crossWave) * stemBend;
        transformed.z += (uWindDir.y * swayWave + uWindDir.x * crossWave) * stemBend;

        // Delicate per-petal edge flutter (skip reproductive organs where aPetalUv.x < -0.5)
        float petalMask = step(-0.5, aPetalUv.x);
        float flutter = sin(uTime * 3.6 + aPetalSeed * 19.0 + plantPhase) * 0.005 * uWindStrength * petalMask;
        transformed += normal * flutter * (aPetalUv.y * aPetalUv.y);`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        #ifdef USE_INSTANCING
          vFlowerWorldPos = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
        #else
          vFlowerWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        #endif`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 uMoonDir;
        uniform vec3 uBaseColor;
        uniform vec3 uMidColor;
        uniform vec3 uTipColor;
        uniform vec3 uSssColor;
        uniform float uSelectGlow;
        uniform float uDewEnabled;
        uniform sampler2D uDetailMap;
        varying vec2 vPetalUv;
        varying float vPetalSeed;
        varying vec3 vFlowerWorldPos;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        // Base -> mid -> tip botanical color gradient + per-petal age/hue variation
        // When vPetalUv.x < -0.5, geometry is a reproductive organ (stamen/anther/disc) using pure vertex color
        vec4 detailSample = texture2D(uDetailMap, vPetalUv);
        if (vPetalUv.x >= -0.5) {
          float tGrad = clamp(vPetalUv.y + (vPetalSeed - 0.5) * 0.1, 0.0, 1.0);
          vec3 gradCol = mix(uBaseColor, uMidColor, smoothstep(0.0, 0.46, tGrad));
          gradCol = mix(gradCol, uTipColor, smoothstep(0.44, 0.96, tGrad));
          // Subtle lighter/blushed petal margin + slight bruise/darkening on aged outer petals (vPetalSeed > 0.82)
          float edgeMask = smoothstep(0.76, 1.0, vPetalUv.y);
          float agedMask = smoothstep(0.80, 0.96, vPetalSeed);
          gradCol += uTipColor * edgeMask * 0.09 * (1.0 - agedMask);
          gradCol = mix(gradCol, uBaseColor * 0.72, edgeMask * agedMask * 0.45);
          diffuseColor.rgb *= gradCol;
        }`,
      )
      .replace(
        '#include <dithering_fragment>',
        `// Thickness-modulated subsurface scattering + moonlit translucency + dew glint
        vec3 viewDirW = normalize(cameraPosition - vFlowerWorldPos);
        vec3 nW = normalize(gl_FrontFacing ? vNormal : -vNormal);
        float thickness = detailSample.r;
        float dewMask = detailSample.b * uDewEnabled;
        float wrapLight = max(0.0, (dot(nW, uMoonDir) + 0.55) / 1.55);
        float backScatter = pow(max(0.0, dot(-viewDirW, uMoonDir)), 2.6);
        float thinness = (1.0 - thickness * 0.75) * smoothstep(0.06, 0.9, vPetalUv.y);
        vec3 sss = uSssColor * (backScatter * 0.58 + wrapLight * 0.12) * thinness;
        // Subtle warm firefly bounce light on underside & petal edges
        float underBounce = max(0.0, -nW.y) * 0.05 + thinness * 0.03;
        sss += vec3(0.45, 0.30, 0.10) * underBounce * (0.4 + 0.6 * sin(vPetalSeed * 12.0));
        // Crisp moonlight specular glint on dew droplets (HIGH & MEDIUM only)
        vec3 halfV = normalize(uMoonDir + viewDirW);
        float dewSpec = pow(max(0.0, dot(nW, halfV)), 96.0) * dewMask * 0.65;
        gl_FragColor.rgb += sss + vec3(0.75, 0.85, 1.0) * dewSpec;

        // Subtle selection rim emphasis (Milestone 8)
        if (uSelectGlow > 0.001) {
          float rim = pow(1.0 - max(0.0, abs(dot(viewDirW, nW))), 2.2);
          gl_FragColor.rgb += uSssColor * rim * uSelectGlow * 0.55;
        }
        #include <dithering_fragment>`,
      );
  };

  material.customProgramCacheKey = () => `petal-mat-${cacheId}-${enableDew ? 'dew' : 'nodew'}`;
  return { material, uniforms: { uSelectGlow } };
}

export function createBotanicalFoliageMaterial(
  plantHeight: number,
  cacheId: string,
  enableDew = true,
): THREE.MeshStandardMaterial {
  const { normalMap, roughnessMap } = getBotanicalVeinMaps();
  const moonDir = new THREE.Vector3(MOON_DIRECTION.x, MOON_DIRECTION.y, MOON_DIRECTION.z).normalize();

  const material = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    roughness: 0.78, // waxy cuticle modulated by roughnessMap.g
    roughnessMap,
    normalMap,
    normalScale: new THREE.Vector2(0.28, 0.28),
    metalness: 0.02,
    side: THREE.DoubleSide,
    vertexColors: true,
  });

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = globalWindUniforms.uTime;
    shader.uniforms.uWindStrength = globalWindUniforms.uWindStrength;
    shader.uniforms.uWindDir = globalWindUniforms.uWindDir;
    shader.uniforms.uGust = globalWindUniforms.uGust;
    shader.uniforms.uPlantHeight = { value: Math.max(0.2, plantHeight) };
    shader.uniforms.uMoonDir = { value: moonDir };
    shader.uniforms.uDewEnabled = { value: enableDew ? 1.0 : 0.0 };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uTime;
        uniform float uWindStrength;
        uniform vec2 uWindDir;
        uniform float uGust;
        uniform float uPlantHeight;
        varying vec3 vFoliageWorldPos;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec4 worldOrigin = modelMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        #ifdef USE_INSTANCING
          worldOrigin = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        #endif
        float hNorm = clamp(position.y / uPlantHeight, 0.0, 1.15);
        float plantPhase = worldOrigin.x * 0.65 + worldOrigin.z * 0.45;
        float swayWave = sin(uTime * 1.25 + plantPhase) * (0.65 + 0.55 * uGust);
        float crossWave = cos(uTime * 1.95 + plantPhase * 1.37) * 0.28;
        float stemBend = pow(hNorm, 1.72) * uWindStrength * 0.048;
        transformed.x += (uWindDir.x * swayWave - uWindDir.y * crossWave) * stemBend;
        transformed.z += (uWindDir.y * swayWave + uWindDir.x * crossWave) * stemBend;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        #ifdef USE_INSTANCING
          vFoliageWorldPos = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
        #else
          vFoliageWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        #endif`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 uMoonDir;
        uniform float uDewEnabled;
        varying vec3 vFoliageWorldPos;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        // Botanical leaf underside is paler, cooler sage-green than waxy upper cuticle
        if (!gl_FrontFacing) {
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.18, 0.26, 0.19), 0.32);
        }`,
      )
      .replace(
        '#include <dithering_fragment>',
        `vec3 viewDirW = normalize(cameraPosition - vFoliageWorldPos);
        vec3 nW = normalize(gl_FrontFacing ? vNormal : -vNormal);
        float backLight = pow(max(0.0, dot(-viewDirW, uMoonDir)), 3.0);
        // Waxy upper cuticle specular glint
        vec3 halfV = normalize(uMoonDir + viewDirW);
        float waxySpec = gl_FrontFacing ? pow(max(0.0, dot(nW, halfV)), 28.0) * (0.08 + 0.18 * uDewEnabled) : 0.0;
        gl_FragColor.rgb += vec3(0.09, 0.16, 0.10) * backLight * 0.35 + vec3(0.55, 0.68, 0.75) * waxySpec;
        #include <dithering_fragment>`,
      );
  };

  material.customProgramCacheKey = () => `botanical-foliage-${cacheId}-${enableDew ? 'dew' : 'nodew'}`;
  return material;
}
