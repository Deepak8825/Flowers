import { fbm2D } from '@/utils/noise';

/**
 * Shared deterministic garden layout math used by grass, paths, beds, and flowers.
 * Keeps the central bench/birdbath clearing and winding path free of grass/clutter.
 */

export const GARDEN_RADIUS = 10.0;

/**
 * X-center of the winding north-south path at a given Z coordinate.
 */
export function getPathCenterX(z: number): number {
  return Math.sin(z * 0.34) * 1.65 + Math.cos(z * 0.17) * 0.45;
}

/**
 * Signed distance from any point (x, z) to the walkable path or central clearing.
 * Returns <= 0 inside the path/clearing, > 0 outside.
 */
export function getPathClearance(x: number, z: number): number {
  // Small central pivot clearing while keeping the center lush
  const centerDist = Math.hypot(x, z) - 0.55;

  // Winding path running roughly from z = +9.5 to z = -9.5
  const pathX = getPathCenterX(z);
  const pathHalfWidth = z > 0 ? 0.54 : 0.48;
  const inZRange = Math.abs(z) <= 9.8;
  const pathDist = inZRange ? Math.abs(x - pathX) - pathHalfWidth : 99;

  return Math.min(centerDist, pathDist);
}

/**
 * Natural grass density weight [0..1] at world (x, z).
 * 0 on paths/clearings, higher in organic tufts and bed edges,
 * tapering off smoothly near the outer perimeter.
 */
export function getGrassDensity(x: number, z: number): number {
  const clearance = getPathClearance(x, z);
  if (clearance < 0.05) return 0;

  const r = Math.hypot(x, z);
  if (r > 12.2) return 0;

  // Smooth edge feathering along path & clearing
  const pathFeather = Math.min(1, (clearance - 0.05) / 0.45);
  // Distance falloff toward outer boundary
  const outerFalloff = r < 7.5 ? 1 : Math.max(0, 1 - (r - 7.5) / 4.7);

  // Organic clumping via FBM
  const clump = fbm2D(x * 0.42 + 19.2, z * 0.42 - 8.4, 3, 2.0, 0.5, 313);
  const tuft = Math.max(0, Math.min(1, (clump - 0.22) / 0.62));

  return pathFeather * outerFalloff * (0.28 + 0.72 * tuft);
}
