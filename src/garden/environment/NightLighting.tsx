'use client';

import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { MOON_DIRECTION } from './terrainMath';
import { useGardenStore } from '@/stores/useGardenStore';
import { TIER_BUDGETS } from '@/systems/qualityTier';

const SHADOW_FRUSTUM_HALF = 11;
const MOON_DISTANCE = 28;

export function NightLighting() {
  const activeTier = useGardenStore((s) => s.activeTier);
  const budget = TIER_BUDGETS[activeTier];
  const { gl, scene, camera } = useThree();

  const dirLightRef = useRef<THREE.DirectionalLight>(null);
  const targetObj = useMemo(() => new THREE.Object3D(), []);

  const moonDir = useMemo(
    () => new THREE.Vector3(MOON_DIRECTION.x, MOON_DIRECTION.y, MOON_DIRECTION.z).normalize(),
    [],
  );

  // Build lightweight procedural night-sky PMREM environment once
  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    pmrem.compileEquirectangularShader();

    const envScene = new THREE.Scene();
    const skyGeo = new THREE.SphereGeometry(10, 24, 16);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      uniforms: {
        uMoonDir: { value: moonDir },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uMoonDir;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          vec3 ground = vec3(0.02, 0.03, 0.04);
          vec3 horizon = vec3(0.05, 0.10, 0.20);
          vec3 zenith = vec3(0.015, 0.035, 0.085);
          vec3 col = d.y >= 0.0
            ? mix(horizon, zenith, smoothstep(0.0, 0.7, d.y))
            : mix(horizon, ground, smoothstep(0.0, -0.35, d.y));
          float moonGlow = pow(max(0.0, dot(d, normalize(uMoonDir))), 12.0);
          col += vec3(0.45, 0.60, 0.90) * moonGlow * 0.85;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    const envMesh = new THREE.Mesh(skyGeo, skyMat);
    envScene.add(envMesh);

    const renderTarget = pmrem.fromScene(envScene, 0.04);
    scene.environment = renderTarget.texture;
    scene.environmentIntensity = 0.42;

    skyGeo.dispose();
    skyMat.dispose();
    pmrem.dispose();

    return () => {
      scene.environment = null;
      renderTarget.dispose();
    };
  }, [gl, scene, moonDir]);

  useEffect(() => {
    scene.add(targetObj);
    return () => {
      scene.remove(targetObj);
    };
  }, [scene, targetObj]);

  // Update shadow map size when tier changes
  useEffect(() => {
    const light = dirLightRef.current;
    if (!light) return;
    if (budget.shadowMapSize > 0) {
      light.shadow.mapSize.set(budget.shadowMapSize, budget.shadowMapSize);
      light.shadow.map?.dispose();
      light.shadow.map = null;
    }
  }, [budget.shadowMapSize]);

  // Camera-following tight shadow frustum snapped to texels to prevent shadow swimming
  useFrame(() => {
    const light = dirLightRef.current;
    if (!light) return;

    const texelWorld = (SHADOW_FRUSTUM_HALF * 2) / Math.max(512, budget.shadowMapSize || 1024);
    const cx = THREE.MathUtils.clamp(camera.position.x, -4, 4);
    const cz = THREE.MathUtils.clamp(camera.position.z, -4, 4);
    const snappedX = Math.round(cx / texelWorld) * texelWorld;
    const snappedZ = Math.round(cz / texelWorld) * texelWorld;

    targetObj.position.set(snappedX, 0, snappedZ);
    targetObj.updateMatrixWorld();

    light.position.set(
      snappedX + moonDir.x * MOON_DISTANCE,
      moonDir.y * MOON_DISTANCE,
      snappedZ + moonDir.z * MOON_DISTANCE,
    );
  });

  const shadowsEnabled = budget.shadowMapSize > 0;

  return (
    <>
      <color attach="background" args={['#081022']} />
      <fogExp2 attach="fog" args={['#0b162c', 0.026]} />

      <hemisphereLight args={['#1d315c', '#0a0f14', 0.58]} />

      <directionalLight
        ref={dirLightRef}
        target={targetObj}
        position={[
          moonDir.x * MOON_DISTANCE,
          moonDir.y * MOON_DISTANCE,
          moonDir.z * MOON_DISTANCE,
        ]}
        intensity={1.75}
        color="#bfd6ff"
        castShadow={shadowsEnabled}
        shadow-camera-left={-SHADOW_FRUSTUM_HALF}
        shadow-camera-right={SHADOW_FRUSTUM_HALF}
        shadow-camera-top={SHADOW_FRUSTUM_HALF}
        shadow-camera-bottom={-SHADOW_FRUSTUM_HALF}
        shadow-camera-near={2}
        shadow-camera-far={55}
        shadow-bias={-0.0004}
        shadow-normalBias={0.025}
      />
    </>
  );
}
