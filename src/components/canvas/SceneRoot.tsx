'use client';

import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { PerformanceMonitor, OrbitControls } from '@react-three/drei';
import { useGardenStore } from '@/stores/useGardenStore';
import { TIER_BUDGETS } from '@/systems/qualityTier';
import { DevToolsCanvas } from './DevTools';
import { NightSky } from '@/garden/environment/NightSky';
import { Terrain } from '@/garden/environment/Terrain';
import { NightLighting } from '@/garden/environment/NightLighting';
import { InstancedGrass } from '@/garden/environment/InstancedGrass';
import { PerimeterFoliage } from '@/garden/environment/PerimeterFoliage';
import { UnderstoryVegetation } from '@/garden/environment/UnderstoryVegetation';
import { HeroFlowers, HERO_PLACEMENTS } from '@/garden/flowers/HeroFlowers';
import { BackgroundFlowers } from '@/garden/flowers/BackgroundFlowers';
import { FLOWER_SPECIES } from '@/garden/flowers/species';
import { FlowerSpeciesId } from '@/garden/flowers/types';
import { getTerrainHeight } from '@/garden/environment/terrainMath';
import { updateWindUniforms } from '@/garden/shaders/windUniforms';

export function SceneRoot() {
  const activeTier = useGardenStore((s) => s.activeTier);
  const qualitySetting = useGardenStore((s) => s.qualitySetting);
  const setActiveTier = useGardenStore((s) => s.setActiveTier);
  const setDprFactor = useGardenStore((s) => s.setDprFactor);
  const setCurrentFps = useGardenStore((s) => s.setCurrentFps);

  const fpsAccumRef = useRef({ frames: 0, elapsed: 0 });
  const { camera } = useThree();

  // Optional ?species=<id>&view=normal|close camera framing for inspection
  const initialFraming = useMemo(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const sp = params.get('species') as FlowerSpeciesId | null;
      const view = params.get('view') === 'close' ? 'close' : 'normal';
      const hero = sp ? HERO_PLACEMENTS.find((h) => h.species === sp) : null;
      if (hero) {
        const def = FLOWER_SPECIES[hero.species];
        const baseY = getTerrainHeight(hero.x, hero.z);
        const tx = hero.x + def.inspectPose.targetOffset[0];
        const ty = baseY + def.inspectPose.targetOffset[1];
        const tz = hero.z + def.inspectPose.targetOffset[2];
        const mult = view === 'close' ? 0.68 : 1.85;
        const cx = hero.x + def.inspectPose.cameraOffset[0] * mult;
        const cy = baseY + def.inspectPose.targetOffset[1] + (def.inspectPose.cameraOffset[1] - def.inspectPose.targetOffset[1]) * mult + (view === 'normal' ? 0.14 : 0.04);
        const cz = hero.z + def.inspectPose.cameraOffset[2] * mult;
        return { target: [tx, ty, tz] as [number, number, number], camPos: [cx, cy, cz] as [number, number, number] };
      }
    }
    return {
      target: [0, 0.55, 0.5] as [number, number, number],
      camPos: [0, 1.55, 5.2] as [number, number, number],
    };
  }, []);

  useEffect(() => {
    camera.position.set(...initialFraming.camPos);
    camera.lookAt(...initialFraming.target);
  }, [camera, initialFraming]);

  useFrame(({ clock }, delta) => {
    updateWindUniforms(clock.getElapsedTime(), 1.0);

    const acc = fpsAccumRef.current;
    acc.frames += 1;
    acc.elapsed += delta;
    if (acc.elapsed >= 0.5) {
      setCurrentFps(Math.round(acc.frames / acc.elapsed));
      acc.frames = 0;
      acc.elapsed = 0;
    }
  });

  const budget = TIER_BUDGETS[activeTier];

  return (
    <>
      <PerformanceMonitor
        bounds={() => [Math.max(24, budget.targetFps - 12), budget.targetFps]}
        onDecline={() => {
          setDprFactor(0.75);
          if (qualitySetting === 'auto') {
            if (activeTier === 'high') setActiveTier('medium');
            else if (activeTier === 'medium') setActiveTier('low');
          }
        }}
        onIncline={() => {
          setDprFactor(1.0);
        }}
      />

      <NightLighting />
      <NightSky />
      <Terrain />
      <InstancedGrass />
      <PerimeterFoliage />
      <UnderstoryVegetation />
      <HeroFlowers />
      <BackgroundFlowers />

      <OrbitControls
        enablePan={true}
        target={initialFraming.target}
        minDistance={0.22}
        maxDistance={15}
        maxPolarAngle={Math.PI * 0.485}
      />

      <DevToolsCanvas />
    </>
  );
}
