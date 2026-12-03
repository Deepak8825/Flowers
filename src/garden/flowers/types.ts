import * as THREE from 'three';

export type FlowerSpeciesId =
  | 'rose'
  | 'tulip'
  | 'lavender'
  | 'lily'
  | 'daisy'
  | 'sunflower'
  | 'bluebell';

export type FlowerLodLevel = 0 | 1 | 2;

export interface FlowerPalette {
  baseColor: THREE.ColorRepresentation;
  midColor: THREE.ColorRepresentation;
  tipColor: THREE.ColorRepresentation;
  subsurfaceColor: THREE.ColorRepresentation;
  sheenColor: THREE.ColorRepresentation;
}

export interface FlowerCollider {
  /** Local-space center offset of the raycast proxy sphere */
  offset: [number, number, number];
  /** Radius of the raycast proxy sphere */
  radius: number;
}

export interface FlowerInspectPose {
  /** Preferred camera offset from flower world origin when inspecting */
  cameraOffset: [number, number, number];
  /** Look-at target offset from flower world origin (usually bloom center) */
  targetOffset: [number, number, number];
}

export interface FlowerGeometryParts {
  /** Bloom petals geometry (uses shared petal material) */
  petals: THREE.BufferGeometry;
  /** Stem, sepals, receptacle & leaves geometry (uses shared botanical foliage material) */
  foliage: THREE.BufferGeometry;
}

export interface FlowerSpeciesDefinition {
  id: FlowerSpeciesId;
  commonName: string;
  botanicalName: string;
  fact: string;
  height: number;
  palette: FlowerPalette;
  collider: FlowerCollider;
  inspectPose: FlowerInspectPose;
  /** Optional future Blender GLB path (Draco/Meshopt + KTX2) to override procedural builder */
  glbPath?: string;
  /** Procedural geometry builder per LOD level (0 = Hero, 1 = Mid, 2 = Far) */
  buildGeometry: (lod: FlowerLodLevel) => FlowerGeometryParts;
}
