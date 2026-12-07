/**
 * Procedural PBR Muse figurine geometry. Every colour comes from the resolved
 * Muse palette, so this module stays literal-colour free.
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

  const bodyGeo = keep(new THREE.CapsuleGeometry(0.42, 0.55, 12, 28));
  const body = new THREE.Mesh(bodyGeo, shellMaterial);
  body.position.y = -0.15;
  body.scale.set(1, 1, 0.82);
  group.add(body);

  const neckGeo = keep(new THREE.CylinderGeometry(0.16, 0.2, 0.16, 24));
  const neck = new THREE.Mesh(neckGeo, shellMaterial);
  neck.position.y = 0.5;
  group.add(neck);

  const headPivot = new THREE.Group();
  headPivot.position.y = 0.58;
  group.add(headPivot);

  const headGeo = keep(new THREE.SphereGeometry(0.42, 40, 32));
  const head = new THREE.Mesh(headGeo, shellMaterial);
  head.position.y = 0.33;
  head.scale.set(1, 0.94, 0.96);
  headPivot.add(head);

  const cupGeo = keep(new THREE.CylinderGeometry(0.15, 0.17, 0.09, 24));
  const grilleGeo = keep(new THREE.SphereGeometry(0.075, 20, 16));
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
    pivot.position.set(side * 0.42, 0.36, 0);
    const cup = new THREE.Mesh(cupGeo, shellMaterial);
    cup.rotation.z = Math.PI / 2;
    pivot.add(cup);
    const grille = new THREE.Mesh(grilleGeo, grilleMat);
    grille.position.x = side * 0.06;
    grille.scale.set(0.6, 1, 1);
    pivot.add(grille);
    pivot.rotation.y = side * 0.35;
    headPivot.add(pivot);
    return pivot;
  };
  const earLeft = makeEar(-1);
  const earRight = makeEar(1);

  const eyeGeo = keep(new THREE.SphereGeometry(0.072, 20, 16));
  const eyeMat = keep(
    new THREE.MeshStandardMaterial({
      color: palette.core,
      emissive: new THREE.Color(palette.coreStrong),
      emissiveIntensity: 1.5,
      roughness: 0.25,
    }),
  );
  const eyeLeft = new THREE.Mesh(eyeGeo, eyeMat);
  eyeLeft.position.set(-0.14, 0.36, 0.36);
  const eyeRight = new THREE.Mesh(eyeGeo, eyeMat);
  eyeRight.position.set(0.14, 0.36, 0.36);
  headPivot.add(eyeLeft, eyeRight);

  const blushGeo = keep(new THREE.SphereGeometry(0.075, 16, 12));
  const blushMat = keep(
    new THREE.MeshStandardMaterial({
      color: palette.blush,
      emissive: new THREE.Color(palette.blush),
      emissiveIntensity: 0.35,
      roughness: 0.9,
      transparent: true,
      opacity: 0.72,
    }),
  );
  for (const side of [-1, 1] as const) {
    const cheek = new THREE.Mesh(blushGeo, blushMat);
    cheek.position.set(side * 0.25, 0.2, 0.3);
    cheek.scale.set(1, 0.7, 0.3);
    headPivot.add(cheek);
  }

  const coreGeo = keep(new THREE.SphereGeometry(0.11, 24, 20));
  const coreMat = keep(
    new THREE.MeshStandardMaterial({
      color: palette.core,
      emissive: new THREE.Color(palette.core),
      emissiveIntensity: 1.1,
      roughness: 0.2,
    }),
  );
  const coreMesh = new THREE.Mesh(coreGeo, coreMat);
  coreMesh.position.set(0, 0.14, 0.34);
  group.add(coreMesh);

  const coreLight = new THREE.PointLight(new THREE.Color(palette.core), 1.1, 3.2, 2);
  coreLight.position.set(0, 0.14, 0.6);
  group.add(coreLight);

  const armGeo = keep(new THREE.CapsuleGeometry(0.085, 0.44, 8, 16));
  const makeArm = (side: 1 | -1): THREE.Group => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.4, 0.28, 0.02);
    const arm = new THREE.Mesh(armGeo, shellMaterial);
    arm.position.y = -0.24;
    pivot.add(arm);
    pivot.rotation.z = side * 0.18;
    group.add(pivot);
    return pivot;
  };
  const armLeft = makeArm(-1);
  const armRight = makeArm(1);

  const ringPivot = new THREE.Group();
  ringPivot.position.y = -1.02;
  group.add(ringPivot);
  const ringGeo = keep(new THREE.TorusGeometry(0.9, 0.055, 18, 72));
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

  const particlePositions = new Float32Array(PARTICLE_COUNT * 3);
  for (let index = 0; index < PARTICLE_COUNT; index += 1) {
    const angle = (index / PARTICLE_COUNT) * Math.PI * 2;
    const radius = 0.9 + 0.22 * Math.sin(index * 2.1);
    particlePositions[index * 3] = Math.cos(angle) * radius;
    particlePositions[index * 3 + 1] = -0.35 + 1.05 * ((index % 5) / 5);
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
    particles,
    armLeft,
    armRight,
    shellMaterial,
    dispose() {
      for (const resource of disposables) resource.dispose();
    },
  };
}
