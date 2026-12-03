'use client';

import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { createRng } from '@/utils/noise';
import { MOON_DIRECTION } from './terrainMath';
import { useGardenStore } from '@/stores/useGardenStore';

const SKY_VERTEX = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const SKY_FRAGMENT = /* glsl */ `
  uniform vec3 uMoonDir;
  uniform float uMoonBrightness;
  varying vec3 vWorldDir;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p *= 2.04;
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 dir = normalize(vWorldDir);
    float h = clamp(dir.y, 0.0, 1.0);

    // Deep nocturnal sky gradient
    vec3 horizonCol = vec3(0.043, 0.086, 0.173); // #0b162c (matches FogExp2)
    vec3 midCol     = vec3(0.022, 0.052, 0.125); // #060d20
    vec3 zenithCol  = vec3(0.009, 0.019, 0.052); // #02050d

    vec3 sky = mix(horizonCol, midCol, smoothstep(0.0, 0.28, h));
    sky = mix(sky, zenithCol, smoothstep(0.24, 0.85, h));

    // Moon alignment & atmospheric halo
    vec3 moonDir = normalize(uMoonDir);
    float cosTheta = clamp(dot(dir, moonDir), -1.0, 1.0);
    float angle = acos(cosTheta);

    // Wide subtle atmospheric scatter + tighter silvery aureole
    float wideGlow = exp(-angle * 3.4) * 0.14;
    float innerHalo = exp(-angle * 15.0) * 0.42;
    vec3 haloColor = vec3(0.46, 0.62, 0.88);
    sky += haloColor * (wideGlow + innerHalo) * uMoonBrightness;

    // Moon disc with procedural lunar maria & limb darkening
    float moonRadius = 0.036;
    float discMask = 1.0 - smoothstep(moonRadius * 0.94, moonRadius * 1.03, angle);

    if (discMask > 0.001) {
      vec3 upRef = abs(moonDir.y) < 0.95 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
      vec3 moonRight = normalize(cross(upRef, moonDir));
      vec3 moonUp = cross(moonDir, moonRight);

      vec2 discUv = vec2(dot(dir, moonRight), dot(dir, moonUp)) / moonRadius;
      float r2 = clamp(dot(discUv, discUv), 0.0, 1.0);
      float limb = mix(0.62, 1.0, sqrt(max(0.0, 1.0 - r2 * 0.85)));

      float maria = fbm(discUv * 2.4 + vec2(1.7, 3.1));
      float craters = fbm(discUv * 6.5 - vec2(2.3, 0.8));
      float albedo = mix(0.74, 1.0, smoothstep(0.32, 0.72, maria * 0.75 + craters * 0.25));

      vec3 moonCol = vec3(0.92, 0.95, 1.0) * (1.55 * uMoonBrightness) * limb * albedo;
      sky = mix(sky, moonCol, discMask);
    }

    gl_FragColor = vec4(sky, 1.0);
  }
`;

const STAR_VERTEX = /* glsl */ `
  attribute float aSize;
  attribute float aPhase;
  attribute float aSpeed;
  attribute vec3 aColor;

  uniform float uTime;
  uniform float uPixelRatio;
  uniform vec3 uMoonDir;

  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec3 dir = normalize(position);

    // Horizon fade + moon glare suppression
    float horizonFade = smoothstep(0.03, 0.24, dir.y);
    float moonAngle = acos(clamp(dot(dir, normalize(uMoonDir)), -1.0, 1.0));
    float moonMask = smoothstep(0.08, 0.28, moonAngle);

    float twinkle = 0.72 + 0.28 * sin(uTime * aSpeed + aPhase);
    vAlpha = horizonFade * moonMask * twinkle;
    vColor = aColor;

    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * uPixelRatio * (180.0 / max(1.0, -mvPosition.z));
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const STAR_FRAGMENT = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float d = length(c) * 2.0;
    float core = exp(-d * d * 4.5);
    float alpha = core * vAlpha;
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(vColor, alpha);
  }
`;

export function NightSky() {
  const activeTier = useGardenStore((s) => s.activeTier);
  const starCount = activeTier === 'low' ? 500 : activeTier === 'medium' ? 900 : 1250;

  const moonDir = useMemo(
    () => new THREE.Vector3(MOON_DIRECTION.x, MOON_DIRECTION.y, MOON_DIRECTION.z).normalize(),
    [],
  );

  const skyMaterial = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: SKY_VERTEX,
        fragmentShader: SKY_FRAGMENT,
        uniforms: {
          uMoonDir: { value: moonDir },
          uMoonBrightness: { value: 1.0 },
        },
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
      }),
    [moonDir],
  );

  const { starGeometry, starMaterial } = useMemo(() => {
    const rng = createRng(2026);
    const positions = new Float32Array(starCount * 3);
    const sizes = new Float32Array(starCount);
    const phases = new Float32Array(starCount);
    const speeds = new Float32Array(starCount);
    const colors = new Float32Array(starCount * 3);

    const palette = [
      new THREE.Color('#bfd7ff'), // cool blue-white
      new THREE.Color('#eef4ff'), // neutral starlight
      new THREE.Color('#ffe9cf'), // warm ivory
    ];

    const radius = 78;
    for (let i = 0; i < starCount; i++) {
      // Uniform distribution over upper hemisphere (y >= 0.02)
      const u = rng();
      const v = rng();
      const theta = u * Math.PI * 2;
      const cosPhi = 0.02 + v * 0.98;
      const sinPhi = Math.sqrt(Math.max(0, 1 - cosPhi * cosPhi));

      positions[i * 3] = radius * sinPhi * Math.cos(theta);
      positions[i * 3 + 1] = radius * cosPhi;
      positions[i * 3 + 2] = radius * sinPhi * Math.sin(theta);

      // Natural magnitude curve: mostly dim, a few bright stars
      const mag = Math.pow(rng(), 3.2);
      sizes[i] = 0.9 + mag * 2.8;
      phases[i] = rng() * Math.PI * 2;
      speeds[i] = 0.6 + rng() * 1.6;

      const c = palette[Math.floor(rng() * palette.length)];
      const brightness = 0.45 + mag * 0.55;
      colors[i * 3] = c.r * brightness;
      colors[i * 3 + 1] = c.g * brightness;
      colors[i * 3 + 2] = c.b * brightness;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    geo.setAttribute('aSpeed', new THREE.BufferAttribute(speeds, 1));
    geo.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));

    const mat = new THREE.ShaderMaterial({
      vertexShader: STAR_VERTEX,
      fragmentShader: STAR_FRAGMENT,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: typeof window !== 'undefined' ? Math.min(window.devicePixelRatio, 2) : 1 },
        uMoonDir: { value: moonDir },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    });

    return { starGeometry: geo, starMaterial: mat };
  }, [starCount, moonDir]);

  const starMatRef = useRef(starMaterial);
  starMatRef.current = starMaterial;

  useEffect(() => {
    return () => {
      starGeometry.dispose();
      starMaterial.dispose();
    };
  }, [starGeometry, starMaterial]);

  useEffect(() => {
    return () => {
      skyMaterial.dispose();
    };
  }, [skyMaterial]);

  useFrame(({ clock }) => {
    starMatRef.current.uniforms.uTime.value = clock.getElapsedTime();
  });

  return (
    <group name="night-sky">
      <mesh material={skyMaterial} renderOrder={-2}>
        <sphereGeometry args={[86, 48, 32]} />
      </mesh>
      <points geometry={starGeometry} material={starMaterial} renderOrder={-1} frustumCulled={false} />
    </group>
  );
}
