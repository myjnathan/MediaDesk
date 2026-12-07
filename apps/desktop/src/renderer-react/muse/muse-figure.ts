/**
 * Procedural PBR Muse designer-vinyl figurine: a chibi vinyl head with a dark
 * glass visor and catchlit eyes, a pear torso, tucked arms, floating feet, a
 * crown charm and a layered pedestal. Every colour resolves from the Muse
 * palette, so this module stays literal-colour free.
 */
import * as THREE from "three";
import type { MuseMaterialFinish } from "../../../../../packages/core/src/muse-3d/types.ts";
import type { MusePalette } from "./muse-tokens.ts";

export interface MuseFigure {
  group: THREE.Group;
  headPivot: THREE.Group;
  earLeft: THREE.Group;
  earRight: THREE.Group;
  eyeLeft: THREE.Mesh;
  eyeRight: THREE.Mesh;
  coreMesh: THREE.Mesh<THREE.SphereGeometry, THREE.MeshStandardMaterial>;
  coreLight: THREE.PointLight;
  ringMesh: THREE.Mesh<THREE.TorusGeometry, THREE.MeshStandardMaterial>;
  ringPivot: THREE.Group;
  orbitalHalo: THREE.Mesh<THREE.TorusGeometry, THREE.MeshStandardMaterial>;
  particles: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>;
  armLeft: THREE.Group;
  armRight: THREE.Group;
  shellMaterial: THREE.MeshPhysicalMaterial | THREE.MeshStandardMaterial;
  dispose(): void;
}

const PARTICLE_COUNT = 18;

function shellMaterialFor(
  finish: MuseMaterialFinish,
  palette: MusePalette,
): THREE.MeshPhysicalMaterial | THREE.MeshStandardMaterial {
  if (finish === "liquid-glass") {
    return new THREE.MeshPhysicalMaterial({
      color: palette.glassCyan,
      roughness: 0.18,
      metalness: 0,
      transmission: 0.72,
      thickness: 0.6,
      ior: 1.45,
      iridescence: 1,
      iridescenceIOR: 1.3,
      clearcoat: 0.2,
      clearcoatRoughness: 0.2,
    });
  }
  if (finish === "graphite") {
    return new THREE.MeshStandardMaterial({
      color: palette.graphite,
      roughness: 0.38,
      metalness: 0.85,
    });
  }
  return new THREE.MeshPhysicalMaterial({
    color: palette.porcelain,
    roughness: 0.62,
    metalness: 0,
    clearcoat: 0.15,
    clearcoatRoughness: 0.5,
    sheen: 0.25,
    sheenColor: new THREE.Color(palette.porcelainShade),
  });
}

export function createMuseFigure(palette: MusePalette, finish: MuseMaterialFinish): MuseFigure {
  const disposables: Array<{ dispose(): void }> = [];
  const keep = <T extends { dispose(): void }>(resource: T): T => {
    disposables.push(resource);
    return resource;
  };

  const group = new THREE.Group();
  const shellMaterial = keep(shellMaterialFor(finish, palette));

  // Pear/drop torso: a wider belly under a narrower sculpted chest.
  const bellyGeo = keep(new THREE.SphereGeometry(0.34, 40, 30));
  const belly = new THREE.Mesh(bellyGeo, shellMaterial);
  belly.position.y = -0.06;
  belly.scale.set(1.02, 0.82, 0.9);
  group.add(belly);

  const chestGeo = keep(new THREE.SphereGeometry(0.26, 36, 26));
  const chest = new THREE.Mesh(chestGeo, shellMaterial);
  chest.position.y = 0.2;
  chest.scale.set(0.92, 0.86, 0.92);
  group.add(chest);

  const collarGeo = keep(new THREE.TorusGeometry(0.19, 0.045, 16, 48));
  const collar = new THREE.Mesh(collarGeo, shellMaterial);
  collar.position.y = 0.4;
  collar.rotation.x = Math.PI / 2;
  group.add(collar);

  // Two small floating vinyl feet tucked symmetrically near the base.
  const footGeo = keep(new THREE.SphereGeometry(0.1, 24, 18));
  for (const side of [-1, 1] as const) {
    const foot = new THREE.Mesh(footGeo, shellMaterial);
    foot.position.set(side * 0.17, -0.4, 0.02);
    foot.scale.set(1, 0.78, 1.12);
    group.add(foot);
  }

  const headPivot = new THREE.Group();
  headPivot.position.y = 0.5;
  group.add(headPivot);

  // Wide, slightly squashed chibi head keeps a sculpted designer-toy read.
  const headGeo = keep(new THREE.SphereGeometry(0.36, 44, 34));
  const head = new THREE.Mesh(headGeo, shellMaterial);
  head.position.y = 0.13;
  head.scale.set(1.06, 0.9, 0.96);
  headPivot.add(head);

  // Smooth dark-slate tinted glass visor across the front of the head.
  const visorMat = keep(
    new THREE.MeshPhysicalMaterial({
      color: palette.visor,
      roughness: 0.14,
      metalness: 0.18,
      clearcoat: 0.9,
      clearcoatRoughness: 0.12,
    }),
  );
  const visorGeo = keep(new THREE.SphereGeometry(0.26, 40, 28));
  const visor = new THREE.Mesh(visorGeo, visorMat);
  visor.position.set(0, 0.16, 0.22);
  visor.scale.set(1, 0.72, 0.55);
  headPivot.add(visor);

  const cupGeo = keep(new THREE.CylinderGeometry(0.1, 0.115, 0.07, 24));
  const grilleGeo = keep(new THREE.SphereGeometry(0.055, 20, 16));
  const grilleMat = keep(
    new THREE.MeshStandardMaterial({
      color: palette.glassRim,
      emissive: new THREE.Color(palette.glassRim),
      emissiveIntensity: 0.45,
      roughness: 0.5,
    }),
  );
  const makeEar = (side: 1 | -1): THREE.Group => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.4, 0.28, 0);
    const cup = new THREE.Mesh(cupGeo, shellMaterial);
    cup.rotation.z = Math.PI / 2;
    pivot.add(cup);
    const grille = new THREE.Mesh(grilleGeo, grilleMat);
    grille.position.x = side * 0.055;
    grille.scale.set(0.55, 1, 1);
    pivot.add(grille);
    pivot.rotation.y = side * 0.35;
    headPivot.add(pivot);
    return pivot;
  };
  const earLeft = makeEar(-1);
  const earRight = makeEar(1);

  // Luminous oval eyes with crisp specular catchlights (children blink together).
  const eyeGeo = keep(new THREE.SphereGeometry(0.058, 24, 20));
  const eyeMat = keep(
    new THREE.MeshStandardMaterial({
      color: palette.core,
      emissive: new THREE.Color(palette.coreStrong),
      emissiveIntensity: 1.6,
      roughness: 0.22,
    }),
  );
  const catchGeo = keep(new THREE.SphereGeometry(0.014, 12, 10));
  const catchMat = keep(
    new THREE.MeshBasicMaterial({ color: palette.porcelainShade, toneMapped: false }),
  );
  const makeEye = (side: 1 | -1): THREE.Mesh => {
    const eye = new THREE.Mesh(eyeGeo, eyeMat);
    eye.position.set(side * 0.125, 0.16, 0.34);
    eye.scale.set(1.15, 1, 0.55);
    const catchlight = new THREE.Mesh(catchGeo, catchMat);
    catchlight.position.set(0.018, 0.022, 0.058);
    eye.add(catchlight);
    headPivot.add(eye);
    return eye;
  };
  const eyeLeft = makeEye(-1);
  const eyeRight = makeEye(1);

  // Soft translucent pastel rose blush, an airbrush not a coral oval.
  const blushGeo = keep(new THREE.SphereGeometry(0.065, 18, 14));
  const blushMat = keep(
    new THREE.MeshStandardMaterial({
      color: palette.blush,
      emissive: new THREE.Color(palette.blush),
      emissiveIntensity: 0.28,
      roughness: 0.95,
      transparent: true,
      opacity: 0.42,
    }),
  );
  for (const side of [-1, 1] as const) {
    const cheek = new THREE.Mesh(blushGeo, blushMat);
    cheek.position.set(side * 0.255, 0.085, 0.3);
    cheek.scale.set(1.1, 0.68, 0.36);
    headPivot.add(cheek);
  }

  // Delicate floating crown halo with a small glowing bud in the centre.
  const haloMat = keep(
    new THREE.MeshStandardMaterial({
      color: palette.core,
      emissive: new THREE.Color(palette.coreStrong),
      emissiveIntensity: 1.1,
      roughness: 0.3,
    }),
  );
  const haloGeo = keep(new THREE.TorusGeometry(0.1, 0.016, 14, 40));
  const halo = new THREE.Mesh(haloGeo, haloMat);
  halo.position.y = 0.5;
  halo.rotation.x = Math.PI / 2;
  headPivot.add(halo);
  const budGeo = keep(new THREE.SphereGeometry(0.028, 16, 12));
  const bud = new THREE.Mesh(budGeo, haloMat);
  bud.position.y = 0.475;
  headPivot.add(bud);

  const coreGeo = keep(new THREE.SphereGeometry(0.095, 24, 20));
  const coreMat = keep(
    new THREE.MeshStandardMaterial({
      color: palette.core,
      emissive: new THREE.Color(palette.core),
      emissiveIntensity: 1.1,
      roughness: 0.2,
    }),
  );
  const coreMesh = new THREE.Mesh(coreGeo, coreMat);
  coreMesh.position.set(0, 0.14, 0.28);
  group.add(coreMesh);

  const coreLight = new THREE.PointLight(new THREE.Color(palette.core), 1.1, 3.2, 2);
  coreLight.position.set(0, 0.14, 0.52);
  group.add(coreLight);

  // Short rounded arms tucked cleanly against the torso sides.
  const armGeo = keep(new THREE.CapsuleGeometry(0.075, 0.24, 10, 18));
  const makeArm = (side: 1 | -1): THREE.Group => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.37, 0.12, 0);
    const arm = new THREE.Mesh(armGeo, shellMaterial);
    arm.position.y = -0.16;
    pivot.add(arm);
    pivot.rotation.z = side * 0.14;
    group.add(pivot);
    return pivot;
  };
  const armLeft = makeArm(-1);
  const armRight = makeArm(1);

  // Pedestal: a glowing outer torus over a frosted inner disc.
  const ringPivot = new THREE.Group();
  ringPivot.position.y = -0.8;
  group.add(ringPivot);
  const ringGeo = keep(new THREE.TorusGeometry(0.78, 0.05, 18, 72));
  const ringMat = keep(
    new THREE.MeshStandardMaterial({
      color: palette.core,
      emissive: new THREE.Color(palette.coreStrong),
      emissiveIntensity: 1.2,
      roughness: 0.3,
      metalness: 0.4,
    }),
  );
  const ringMesh = new THREE.Mesh(ringGeo, ringMat);
  ringMesh.rotation.x = Math.PI / 2;
  ringPivot.add(ringMesh);

  const discGeo = keep(new THREE.CylinderGeometry(0.72, 0.72, 0.025, 48));
  const discMat = keep(
    new THREE.MeshStandardMaterial({
      color: palette.pedestal,
      roughness: 0.95,
      metalness: 0,
      transparent: true,
      opacity: 0.55,
    }),
  );
  const disc = new THREE.Mesh(discGeo, discMat);
  disc.position.y = -0.015;
  ringPivot.add(disc);

  // A slim oblique orbital accent halo read at every 360° orbit angle.
  const orbitGeo = keep(new THREE.TorusGeometry(0.62, 0.012, 12, 64));
  const orbitMat = keep(
    new THREE.MeshStandardMaterial({
      color: palette.core,
      emissive: new THREE.Color(palette.coreStrong),
      emissiveIntensity: 0.9,
      roughness: 0.3,
      metalness: 0.3,
      transparent: true,
      opacity: 0.75,
    }),
  );
  const orbitalHalo = new THREE.Mesh(orbitGeo, orbitMat);
  orbitalHalo.rotation.set(1.15, 0, 0.5);
  group.add(orbitalHalo);

  const particlePositions = new Float32Array(PARTICLE_COUNT * 3);
  for (let index = 0; index < PARTICLE_COUNT; index += 1) {
    const angle = (index / PARTICLE_COUNT) * Math.PI * 2;
    const radius = 0.72 + 0.14 * Math.sin(index * 2.1);
    particlePositions[index * 3] = Math.cos(angle) * radius;
    particlePositions[index * 3 + 1] = -0.3 + 0.9 * ((index % 5) / 5);
    particlePositions[index * 3 + 2] = Math.sin(angle) * radius;
  }
  const particleGeo = keep(new THREE.BufferGeometry());
  particleGeo.setAttribute("position", new THREE.BufferAttribute(particlePositions, 3));
  const particleMat = keep(
    new THREE.PointsMaterial({
      color: new THREE.Color(palette.core),
      size: 0.05,
      transparent: true,
      opacity: 0.2,
      depthWrite: false,
    }),
  );
  const particles = new THREE.Points(particleGeo, particleMat);
  group.add(particles);

  return {
    group,
    headPivot,
    earLeft,
    earRight,
    eyeLeft,
    eyeRight,
    coreMesh,
    coreLight,
    ringMesh,
    ringPivot,
    orbitalHalo,
    particles,
    armLeft,
    armRight,
    shellMaterial,
    dispose() {
      for (const resource of disposables) resource.dispose();
    },
  };
}
