import * as THREE from 'three';

/**
 * Shared global wind uniforms updated once per frame without allocations.
 */
export const globalWindUniforms = {
  uTime: { value: 0 },
  uWindStrength: { value: 1.0 },
  uWindDir: { value: new THREE.Vector2(0.85, 0.52).normalize() },
  uGust: { value: 0.0 },
};

let reducedMotionCached: boolean | null = null;

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined') return false;
  if (reducedMotionCached === null) {
    reducedMotionCached = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }
  return reducedMotionCached;
}

export function updateWindUniforms(elapsedTime: number, windStrengthSetting = 1.0) {
  const motionScale = prefersReducedMotion() ? 0.22 : 1.0;
  globalWindUniforms.uTime.value = elapsedTime;
  globalWindUniforms.uWindStrength.value = windStrengthSetting * motionScale;
  // Slow organic gust envelope
  const gust =
    0.5 +
    0.32 * Math.sin(elapsedTime * 0.42) +
    0.18 * Math.sin(elapsedTime * 1.07 + 1.4);
  globalWindUniforms.uGust.value = gust;
}
