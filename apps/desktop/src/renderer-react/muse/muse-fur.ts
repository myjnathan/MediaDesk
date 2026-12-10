/**
 * Deterministic procedural lamb fleece. Ten thin concentric fur shells wrap
 * every sculpted body part in a fuzzy 360-degree halo: inner shells darken
 * toward a warm plush shade while the outer wisps brighten to crisp cream,
 * luminous cyan or soft silver. The shell alphaMap is an isotropic tuft map so
 * the fur reads as true curly fleece, never striped marble. No literal colours
 * and no CSS colour strings live here.
 */
import * as THREE from "three";
import type { MuseMaterialFinish } from "../../../../../packages/core/src/muse-3d/types.ts";
import { createFurAlphaTexture, createFurBumpTexture } from "./muse-fur-textures.ts";
import type { MusePalette } from "./muse-tokens.ts";

const SHELL_COUNT = 10;
const INNER_OFFSET = 0.005;
const OUTER_OFFSET = 0.072;

/** Ten evenly spaced shells, from the dense base fur to the wispy outer tips. */
const SHELL_OFFSETS: readonly number[] = Array.from(
  { length: SHELL_COUNT },
  (_, index) => INNER_OFFSET + ((OUTER_OFFSET - INNER_OFFSET) * index) / (SHELL_COUNT - 1),
);

/** Tighter shell stack for paws, feet, ears and tail so they never balloon. */
export const SMALL_SHELL_OFFSETS: readonly number[] = SHELL_OFFSETS.map((offset) => offset * 0.4);

interface ShellStyle {
  inner: THREE.Color;
  outer: THREE.Color;
  sheen: THREE.Color;
  shade: THREE.Color;
  opacity: readonly [number, number];
  alphaTest: readonly [number, number];
  emissive: readonly [number, number];
  roughness: readonly [number, number];
}

export interface FluffyMaterials {
  readonly base: THREE.MeshPhysicalMaterial;
  readonly face: THREE.MeshPhysicalMaterial;
  readonly shells: readonly THREE.MeshPhysicalMaterial[];
  track(geometry: THREE.BufferGeometry): void;
  dispose(): void;
}

function createBaseMaterial(
  palette: MusePalette,
  finish: MuseMaterialFinish,
  bump: THREE.Texture,
): THREE.MeshPhysicalMaterial {
  if (finish === "liquid-glass") {
    return new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(palette.glassCyan),
      roughness: 0.22,
      metalness: 0,
      transmission: 0.72,
      thickness: 0.5,
      ior: 1.45,
      iridescence: 1,
      iridescenceIOR: 1.3,
      clearcoat: 1,
      clearcoatRoughness: 0.1,
      sheen: 1,
      sheenColor: new THREE.Color(palette.glassRim),
      sheenRoughness: 0.4,
      bumpMap: bump,
      bumpScale: 0.03,
      roughnessMap: bump,
    });
  }
  if (finish === "graphite") {
    return new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(palette.graphite),
      roughness: 0.8,
      metalness: 0.2,
      sheen: 1,
      sheenColor: new THREE.Color(palette.graphiteHighlight),
      sheenRoughness: 0.5,
      bumpMap: bump,
      bumpScale: 0.035,
      roughnessMap: bump,
    });
  }
  return new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(palette.fleece),
    roughness: 0.92,
    metalness: 0,
    sheen: 1,
    sheenColor: new THREE.Color(palette.fleeceShade),
    sheenRoughness: 0.68,
    bumpMap: bump,
    bumpScale: 0.045,
    roughnessMap: bump,
  });
}

function shellStyle(palette: MusePalette, finish: MuseMaterialFinish): ShellStyle {
  if (finish === "liquid-glass") {
    return {
      inner: new THREE.Color(palette.glassRim),
      outer: new THREE.Color(palette.glassCyan),
      sheen: new THREE.Color(palette.glassCyan),
      shade: new THREE.Color(palette.glassRim),
      opacity: [0.85, 0.53],
      alphaTest: [0.12, 0.68],
      emissive: [0.015, 0.065],
      roughness: [0.86, 0.7],
    };
  }
  if (finish === "graphite") {
    // Charcoal velvet: the highlighted tips stay continuous and moderately
    // opaque instead of breaking into sparse bright dust motes.
    return {
      inner: new THREE.Color(palette.graphite),
      outer: new THREE.Color(palette.graphiteHighlight),
      sheen: new THREE.Color(palette.graphiteHighlight),
      shade: new THREE.Color(palette.graphiteEdge),
      opacity: [0.82, 0.6],
      alphaTest: [0.08, 0.4],
      emissive: [0.008, 0.028],
      roughness: [0.92, 0.8],
    };
  }
  // Warm fleeceShade root AO under airy cream tips.
  return {
    inner: new THREE.Color(palette.fleeceShade),
    outer: new THREE.Color(palette.fleece),
    sheen: new THREE.Color(palette.fleeceShade),
    shade: new THREE.Color(palette.fleeceShade),
    opacity: [0.86, 0.52],
    alphaTest: [0.12, 0.58],
    emissive: [0.02, 0.07],
    roughness: [0.86, 0.7],
  };
}

function createShells(
  palette: MusePalette,
  finish: MuseMaterialFinish,
  alpha: THREE.Texture,
): THREE.MeshPhysicalMaterial[] {
  const style = shellStyle(palette, finish);
  const mix = (pair: readonly [number, number], level: number) =>
    pair[0] + (pair[1] - pair[0]) * level;
  return Array.from({ length: SHELL_COUNT }, (_, index) => {
    const level = index / (SHELL_COUNT - 1);
    return new THREE.MeshPhysicalMaterial({
      color: style.inner.clone().lerp(style.outer, level),
      roughness: mix(style.roughness, level),
      metalness: 0,
      sheen: 1,
      sheenColor: style.sheen,
      sheenRoughness: 0.42,
      emissive: style.shade,
      emissiveIntensity: mix(style.emissive, level),
      transparent: true,
      opacity: mix(style.opacity, level),
      alphaMap: alpha,
      alphaTest: mix(style.alphaTest, level),
      side: THREE.FrontSide,
      depthWrite: false,
    });
  });
}

/**
 * Matte velvet muzzle for every finish. High roughness, no clearcoat and a
 * modest sheen seat the inset flush into the fleece instead of reading as a
 * separate glossy dome.
 */
function createFaceMaterial(
  palette: MusePalette,
  finish: MuseMaterialFinish,
  bump: THREE.Texture,
): THREE.MeshPhysicalMaterial {
  if (finish === "liquid-glass") {
    return new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(palette.glassCyan),
      roughness: 0.94,
      metalness: 0,
      clearcoat: 0,
      sheen: 0.7,
      sheenColor: new THREE.Color(palette.glassRim),
      sheenRoughness: 0.62,
      transmission: 0.35,
      thickness: 0.28,
      ior: 1.4,
      bumpMap: bump,
      bumpScale: 0.014,
    });
  }
  const graphite = finish === "graphite";
  return new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(graphite ? palette.graphite : palette.fleece),
    roughness: 0.94,
    metalness: 0,
    clearcoat: 0,
    sheen: 0.7,
    sheenColor: new THREE.Color(graphite ? palette.graphiteHighlight : palette.fleeceShade),
    sheenRoughness: 0.6,
    bumpMap: bump,
    bumpScale: 0.02,
  });
}

export function createFluffyMaterials(
  palette: MusePalette,
  finish: MuseMaterialFinish,
): FluffyMaterials {
  const bump = createFurBumpTexture();
  const alpha = createFurAlphaTexture();
  const base = createBaseMaterial(palette, finish, bump);
  const face = createFaceMaterial(palette, finish, bump);
  const shells = createShells(palette, finish, alpha);
  const tracked: THREE.BufferGeometry[] = [];
  let disposed = false;
  return {
    base,
    face,
    shells,
    track(geometry) {
      tracked.push(geometry);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      bump.dispose();
      alpha.dispose();
      base.dispose();
      face.dispose();
      for (const material of shells) material.dispose();
      for (const geometry of tracked) geometry.dispose();
    },
  };
}

export interface FleeceOptions {
  /** Peak radial displacement as a fraction of the base radius. */
  amplitude: number;
  /** Number of soft wool lobes swept around the vertical axis. */
  lobes: number;
  /** 0..1 how strongly the front face area is smoothed and flattened. */
  frontFlatten: number;
}

/**
 * Sink gentle 3D trigonometric wool lobes into a sphere and smooth the front
 * face area so the muzzle sits flush. Deterministic and in-place.
 */
export function sculptFleece(
  geometry: THREE.BufferGeometry,
  options: FleeceOptions,
): THREE.BufferGeometry {
  if (!geometry.getAttribute("normal")) geometry.computeVertexNormals();
  const position = geometry.getAttribute("position");
  const { amplitude, lobes, frontFlatten } = options;
  for (let index = 0; index < position.count; index += 1) {
    const x = position.getX(index);
    const y = position.getY(index);
    const z = position.getZ(index);
    const length = Math.hypot(x, y, z) || 1;
    const nx = x / length;
    const ny = y / length;
    const nz = z / length;
    const theta = Math.atan2(nz, nx);
    const phi = Math.acos(Math.min(1, Math.max(-1, ny)));
    // Theta is unstable at the poles, so fade the wool lobes out over a small
    // polar cap: the crown stays a plump, round dome instead of pinching into
    // an onion tip.
    const poleDamp = THREE.MathUtils.smoothstep(Math.sqrt(nx * nx + nz * nz), 0.06, 0.4);
    const wool =
      (Math.sin(theta * lobes + phi * 2.3) * 0.5 +
        Math.sin(theta * (lobes + 2) - phi * 3.7) * 0.3 +
        Math.cos(phi * 6.1 + theta * 1.7) * 0.2) *
      poleDamp;
    const front = Math.max(0, nz);
    const flatten = 1 - front * front * frontFlatten;
    const scale = (length + amplitude * wool * flatten) / length;
    let nextZ = z * scale;
    if (front > 0) nextZ -= front * front * frontFlatten * amplitude * 0.6 * poleDamp;
    position.setXYZ(index, x * scale, y * scale, nextZ);
  }
  position.needsUpdate = true;
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

function inflateGeometry(source: THREE.BufferGeometry, offset: number): THREE.BufferGeometry {
  if (!source.getAttribute("normal")) source.computeVertexNormals();
  const geometry = source.clone();
  const position = geometry.getAttribute("position");
  const normal = geometry.getAttribute("normal");
  if (normal) {
    for (let index = 0; index < position.count; index += 1) {
      position.setXYZ(
        index,
        position.getX(index) + normal.getX(index) * offset,
        position.getY(index) + normal.getY(index) * offset,
        position.getZ(index) + normal.getZ(index) * offset,
      );
    }
    position.needsUpdate = true;
  }
  geometry.computeBoundingSphere();
  return geometry;
}

/**
 * The sculpted base fleece mesh plus ten concentric translucent fur shells.
 * Shell geometry is registered on the shared materials so one dispose call
 * releases every clone.
 */
export function createFluffyBodyPart(
  geometry: THREE.BufferGeometry,
  materials: FluffyMaterials,
  shellOffsets: readonly number[] = SHELL_OFFSETS,
): THREE.Group {
  const group = new THREE.Group();
  group.add(new THREE.Mesh(geometry, materials.base));
  for (let index = 0; index < materials.shells.length; index += 1) {
    const offset = shellOffsets[Math.min(index, shellOffsets.length - 1)];
    const shellGeometry = inflateGeometry(geometry, offset);
    materials.track(shellGeometry);
    group.add(new THREE.Mesh(shellGeometry, materials.shells[index]));
  }
  return group;
}
