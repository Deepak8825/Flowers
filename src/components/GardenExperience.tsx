'use client';

import { useCallback, useEffect, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import * as THREE from 'three';
import { SceneRoot } from './canvas/SceneRoot';
import { DevToolsPanel } from './canvas/DevTools';
import { useGardenStore } from '@/stores/useGardenStore';
import {
  detectInitialQualityTier,
  detectWebGL2Support,
  QualitySetting,
  TIER_BUDGETS,
} from '@/systems/qualityTier';

export default function GardenExperience() {
  const [webgl2Supported, setWebgl2Supported] = useState<boolean | null>(null);
  const [contextLost, setContextLost] = useState(false);

  const qualitySetting = useGardenStore((s) => s.qualitySetting);
  const activeTier = useGardenStore((s) => s.activeTier);
  const detectionInfo = useGardenStore((s) => s.detectionInfo);
  const dprFactor = useGardenStore((s) => s.dprFactor);
  const currentFps = useGardenStore((s) => s.currentFps);
  const setQualitySetting = useGardenStore((s) => s.setQualitySetting);
  const setDetectionInfo = useGardenStore((s) => s.setDetectionInfo);

  useEffect(() => {
    const supported = detectWebGL2Support();
    setWebgl2Supported(supported);
    if (!supported) return;

    let cancelled = false;
    detectInitialQualityTier().then((info) => {
      if (!cancelled) {
        setDetectionInfo(info);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [setDetectionInfo]);

  const handleCreated = useCallback(({ gl }: { gl: THREE.WebGLRenderer }) => {
    const canvas = gl.domElement;
    const onLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const onRestored = () => {
      setContextLost(false);
    };
    canvas.addEventListener('webglcontextlost', onLost, false);
    canvas.addEventListener('webglcontextrestored', onRestored, false);
  }, []);

  if (webgl2Supported === false) {
    return (
      <main
        style={{
          width: '100vw',
          height: '100vh',
          display: 'grid',
          placeItems: 'center',
          background: 'radial-gradient(circle at 50% 35%, #111c38 0%, #050914 75%)',
          padding: '24px',
          textAlign: 'center',
        }}
      >
        <div
          style={{
            maxWidth: '420px',
            padding: '24px',
            borderRadius: '14px',
            background: 'rgba(10, 16, 32, 0.85)',
            border: '1px solid rgba(184, 207, 245, 0.16)',
          }}
        >
          <h1 style={{ margin: '0 0 8px', fontSize: '1.25rem', fontWeight: 500 }}>
            WebGL2 Unavailable
          </h1>
          <p style={{ margin: 0, fontSize: '0.92rem', lineHeight: 1.5, color: '#9fb0cc' }}>
            Enchanted requires WebGL2 to render the 3D night garden. Please enable hardware
            acceleration or try a modern browser.
          </p>
        </div>
      </main>
    );
  }

  if (webgl2Supported === null) {
    return (
      <main
        style={{
          width: '100vw',
          height: '100vh',
          display: 'grid',
          placeItems: 'center',
          background: '#050914',
          color: '#9fb0cc',
          fontSize: '0.9rem',
        }}
      >
        Initializing night garden…
      </main>
    );
  }

  const budget = TIER_BUDGETS[activeTier];
  const targetDpr = Math.max(1, budget.dprCap * dprFactor);

  return (
    <div style={{ position: 'relative', width: '100vw', height: '100vh', overflow: 'hidden' }}>
      <DevToolsPanel />

      <Canvas
        dpr={[1, targetDpr]}
        shadows={budget.shadowMapSize > 0 ? 'soft' : false}
        camera={{ position: [0, 1.55, 5.2], fov: 48, near: 0.05, far: 140 }}
        gl={{
          antialias: activeTier !== 'low',
          powerPreference: 'high-performance',
          toneMapping: THREE.AgXToneMapping,
          toneMappingExposure: 1.0,
          outputColorSpace: THREE.SRGBColorSpace,
        }}
        onCreated={handleCreated}
      >
        <SceneRoot />
      </Canvas>

      {contextLost && (
        <div
          role="alert"
          style={{
            position: 'absolute',
            inset: 0,
            display: 'grid',
            placeItems: 'center',
            background: 'rgba(5, 9, 20, 0.88)',
            zIndex: 50,
            padding: '24px',
            textAlign: 'center',
          }}
        >
          <div>
            <p style={{ margin: '0 0 6px', fontSize: '1.05rem' }}>Graphics context lost</p>
            <p style={{ margin: 0, fontSize: '0.85rem', color: '#9fb0cc' }}>
              Attempting to restore WebGL2 rendering…
            </p>
          </div>
        </div>
      )}

      {/* Minimal Milestone 1 quality-tier & FPS readout */}
      <aside
        aria-label="Quality and performance controls"
        style={{
          position: 'absolute',
          bottom: '16px',
          right: '16px',
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          padding: '8px 12px',
          borderRadius: '10px',
          background: 'rgba(8, 13, 28, 0.72)',
          backdropFilter: 'blur(8px)',
          border: '1px solid rgba(184, 207, 245, 0.14)',
          fontSize: '0.78rem',
          color: '#cdd8eb',
          zIndex: 20,
        }}
      >
        <span>{currentFps} FPS</span>
        <span style={{ opacity: 0.35 }}>|</span>
        <span>
          Tier: <strong>{activeTier.toUpperCase()}</strong>
          {detectionInfo ? ` (${detectionInfo.method})` : ''}
        </span>
        <label htmlFor="quality-select" style={{ position: 'absolute', left: '-9999px' }}>
          Quality tier
        </label>
        <select
          id="quality-select"
          value={qualitySetting}
          onChange={(e) => setQualitySetting(e.target.value as QualitySetting)}
          style={{
            background: 'rgba(18, 28, 54, 0.9)',
            color: '#e6ecf5',
            border: '1px solid rgba(184, 207, 245, 0.22)',
            borderRadius: '6px',
            padding: '3px 6px',
            fontSize: '0.76rem',
            cursor: 'pointer',
          }}
        >
          <option value="auto">Auto</option>
          <option value="low">Low</option>
          <option value="medium">Medium</option>
          <option value="high">High</option>
        </select>
      </aside>
    </div>
  );
}
