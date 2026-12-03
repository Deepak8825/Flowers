import { fbm2D } from '@/utils/noise';

/**
 * Shared moon direction (normalized) used by both the sky dome moon disc
 * and the shadow-casting directional light so shadows align with the moon.
 */
export const MOON_DIRECTION = {
  x: -0.46,
  y: 0.42,
  z: -0.78,
};

/**
 * Deterministic garden ground height at world (x, z).
 * Central area stays gently walkable; outer perimeter rises softly into berms.
 */
export function getTerrainHeight(x: number, z: number): number {
  const distFromCenter = Math.hypot(x, z);

  // Broad, gentle garden undulation
  const broad = (fbm2D(x * 0.085 + 11.3, z * 0.085 - 4.7, 3, 2.0, 0.5, 42) - 0.5) * 0.48;
  // Fine micro-relief
  const detail = (fbm2D(x * 0.32 - 3.1, z * 0.32 + 7.9, 2, 2.1, 0.45, 108) - 0.5) * 0.08;

  // Keep the central clearing (~radius 3.5m) calmer for the future bench & birdbath
  const centerFlatten = Math.min(1, Math.max(0.22, (distFromCenter - 1.5) / 5.5));

  // Soft perimeter berm rising outside ~8.5m
  const bermT = Math.max(0, (distFromCenter - 8.5) / 6.5);
  const berm = bermT * bermT * 0.85;

  return (broad * centerFlatten) + detail + berm;
}
