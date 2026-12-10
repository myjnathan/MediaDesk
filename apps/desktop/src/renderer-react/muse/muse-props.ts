/**
 * Signature F2 liquid-glass accessories: the frosted ice-blue collar ring, the
 * hovering crystal five-point star with its point light, a delicate horizontal
 * shimmer halo, the floating glass typing keys fanned in front of the paws and
 * the rising thought bubbles. Every material and geometry is handed to the
 * caller's tracker for one clean dispose. Transforms are driven only by the
 * pose frame, never a local clock.
 */
import * as THREE from "three";
import type { MusePalette } from "./muse-tokens.ts";

export const MUSE_STAR_Y = 1.02;

const COLLAR_RADIUS = 0.56;
const COLLAR_Y = -0.06;

export type ResourceTracker = <T extends { dispose(): void }>(resource: T) => T;

export interface MuseProps {
  ringPivot: THREE.Group;
  ringMesh: THREE.Mesh<THREE.TorusGeometry, THREE.MeshPhysicalMaterial>;
  starPivot: THREE.Group;
  coreMesh: THREE.Mesh<THREE.ExtrudeGeometry, THREE.MeshPhysicalMaterial>;
  coreLight: THREE.PointLight;
  orbitalHalo: THREE.Mesh<THREE.TorusGeometry, THREE.MeshStandardMaterial>;
  particles: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>;
  writingKeys: THREE.Group;
  thoughtBubbles: THREE.Group;
}

const PARTICLE_COUNT = 20;
const KEY_COUNT = 7;

function createStarGeometry(keep: ResourceTracker): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  const outer = 0.092;
  const inner = 0.04;
  for (let point = 0; point < 10; point += 1) {
    const angle = -Math.PI / 2 + (point * Math.PI) / 5;
    const radius = point % 2 === 0 ? outer : inner;
    const x = Math.cos(angle) * radius;
    const y = Math.sin(angle) * radius;
    if (point === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  const geometry = keep(
    new THREE.ExtrudeGeometry(shape, {
      depth: 0.022,
      bevelEnabled: true,
      bevelThickness: 0.008,
      bevelSize: 0.007,
      bevelSegments: 3,
      steps: 1,
    }),
  );
  geometry.center();
  return geometry;
}

function createCollar(palette: MusePalette, keep: ResourceTracker): MuseProps["ringPivot"] & {
  mesh: MuseProps["ringMesh"];
} {
  const pivot = new THREE.Group();
  pivot.position.y = COLLAR_Y;
  const material = keep(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(palette.glassCyan),
      roughness: 0.12,
      metalness: 0,
      transmission: 0.78,
      thickness: 0.45,
      ior: 1.45,
      clearcoat: 1,
      clearcoatRoughness: 0.06,
      emissive: new THREE.Color(palette.glassRim),
      emissiveIntensity: 0.3,
      transparent: true,
      opacity: 0.94,
    }),
  );
  const mesh = new THREE.Mesh(keep(new THREE.TorusGeometry(COLLAR_RADIUS, 0.052, 24, 64)), material);
  mesh.rotation.x = Math.PI / 2;
  pivot.add(mesh);
  return Object.assign(pivot, { mesh });
}

function createStar(
  palette: MusePalette,
  keep: ResourceTracker,
): Pick<MuseProps, "starPivot" | "coreMesh" | "coreLight"> {
  const starPivot = new THREE.Group();
  starPivot.position.y = MUSE_STAR_Y;
  const material = keep(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(palette.glassCyan),
      roughness: 0.08,
      metalness: 0,
      transmission: 0.5,
      thickness: 0.18,
      ior: 1.6,
      clearcoat: 1,
      clearcoatRoughness: 0.04,
      emissive: new THREE.Color(palette.core),
      emissiveIntensity: 0.85,
      transparent: true,
      opacity: 0.96,
    }),
  );
  const coreMesh = new THREE.Mesh(createStarGeometry(keep), material);
  starPivot.add(coreMesh);
  const coreLight = new THREE.PointLight(new THREE.Color(palette.core), 1.1, 3.2, 2);
  coreLight.position.set(0, 0, 0.12);
  starPivot.add(coreLight);
  return { starPivot, coreMesh, coreLight };
}

function createHalo(
  palette: MusePalette,
  keep: ResourceTracker,
): Pick<MuseProps, "orbitalHalo" | "particles"> {
  const haloMaterial = keep(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(palette.core),
      emissive: new THREE.Color(palette.coreStrong),
      emissiveIntensity: 0,
      roughness: 0.3,
      metalness: 0.3,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    }),
  );
  // A delicate horizontal shimmer that hugs the floating collar ring, so it
  // never slices diagonally across the lamb's face.
  const orbitalHalo = new THREE.Mesh(
    keep(new THREE.TorusGeometry(COLLAR_RADIUS + 0.02, 0.006, 12, 80)),
    haloMaterial,
  );
  orbitalHalo.position.y = COLLAR_Y;
  orbitalHalo.rotation.x = Math.PI / 2;

  const positions = new Float32Array(PARTICLE_COUNT * 3);
  for (let index = 0; index < PARTICLE_COUNT; index += 1) {
    const angle = (index / PARTICLE_COUNT) * Math.PI * 2;
    const radius = 0.72 + 0.14 * Math.sin(index * 2.1);
    positions[index * 3] = Math.cos(angle) * radius;
    positions[index * 3 + 1] = -0.3 + 0.9 * ((index % 5) / 5);
    positions[index * 3 + 2] = Math.sin(angle) * radius;
  }
  const particleGeometry = keep(new THREE.BufferGeometry());
  particleGeometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const particleMaterial = keep(
    new THREE.PointsMaterial({
      color: new THREE.Color(palette.core),
      size: 0.05,
      transparent: true,
      opacity: 0.2,
      depthWrite: false,
    }),
  );
  const particles = new THREE.Points(particleGeometry, particleMaterial);
  return { orbitalHalo, particles };
}

function createKeyGeometry(keep: ResourceTracker): THREE.ExtrudeGeometry {
  const halfWidth = 0.045;
  const halfHeight = 0.03;
  const radius = 0.012;
  const shape = new THREE.Shape();
  shape.moveTo(-halfWidth + radius, -halfHeight);
  shape.lineTo(halfWidth - radius, -halfHeight);
  shape.quadraticCurveTo(halfWidth, -halfHeight, halfWidth, -halfHeight + radius);
  shape.lineTo(halfWidth, halfHeight - radius);
  shape.quadraticCurveTo(halfWidth, halfHeight, halfWidth - radius, halfHeight);
  shape.lineTo(-halfWidth + radius, halfHeight);
  shape.quadraticCurveTo(-halfWidth, halfHeight, -halfWidth, halfHeight - radius);
  shape.lineTo(-halfWidth, -halfHeight + radius);
  shape.quadraticCurveTo(-halfWidth, -halfHeight, -halfWidth + radius, -halfHeight);
  const geometry = keep(
    new THREE.ExtrudeGeometry(shape, {
      depth: 0.026,
      bevelEnabled: true,
      bevelThickness: 0.006,
      bevelSize: 0.006,
      bevelSegments: 2,
      steps: 1,
    }),
  );
  geometry.center();
  return geometry;
}

function createWritingKeys(palette: MusePalette, keep: ResourceTracker): THREE.Group {
  const group = new THREE.Group();
  group.position.set(0, -0.26, 0.44);
  group.visible = false;
  const geometry = createKeyGeometry(keep);
  const material = keep(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(palette.glassCyan),
      roughness: 0.08,
      metalness: 0,
      transmission: 0.82,
      thickness: 0.16,
      ior: 1.4,
      clearcoat: 1,
      transparent: true,
      opacity: 0.74,
    }),
  );
  for (let index = 0; index < KEY_COUNT; index += 1) {
    const key = new THREE.Mesh(geometry, material);
    const t = index - (KEY_COUNT - 1) / 2;
    const span = t / ((KEY_COUNT - 1) / 2);
    key.position.set(t * 0.088, 0, 0.05 * (1 - span * span) - 0.02);
    key.rotation.set(0.32, span * 0.5, 0);
    group.add(key);
  }
  return group;
}

function createThoughtBubbles(palette: MusePalette, keep: ResourceTracker): THREE.Group {
  const group = new THREE.Group();
  group.position.set(0.34, 0.42, 0.1);
  group.visible = false;
  const specs = [
    { radius: 0.034, y: 0.02, z: 0.0 },
    { radius: 0.052, y: 0.12, z: 0.02 },
    { radius: 0.072, y: 0.24, z: 0.04 },
  ];
  for (const spec of specs) {
    const material = keep(
      new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(palette.glassCyan),
        roughness: 0.08,
        metalness: 0,
        transmission: 0.82,
        thickness: 0.12,
        ior: 1.35,
        clearcoat: 1,
        transparent: true,
        opacity: 0.5,
      }),
    );
    const bubble = new THREE.Mesh(keep(new THREE.SphereGeometry(spec.radius, 16, 12)), material);
    bubble.position.set(spec.radius * 0.3, spec.y, spec.z);
    bubble.userData.baseY = spec.y;
    group.add(bubble);
  }
  return group;
}

export function createMuseProps(palette: MusePalette, keep: ResourceTracker): MuseProps {
  const collar = createCollar(palette, keep);
  const star = createStar(palette, keep);
  const halo = createHalo(palette, keep);
  return {
    ringPivot: collar,
    ringMesh: collar.mesh,
    ...star,
    ...halo,
    writingKeys: createWritingKeys(palette, keep),
    thoughtBubbles: createThoughtBubbles(palette, keep),
  };
}
