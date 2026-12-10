/**
 * F2 "Fluffy Cloud-Lamb" studio sprite: one sculpted fleece head and a plump
 * pear-cloud body wrap a short-nap cream muzzle, oversized glossy ocean eyes
 * with twin catchlights, soft rose blush, a cocoa omega smile above a rounded
 * nose button, and wide floppy lop ears with pink lining. Stubby plush paws,
 * dangling feet and a cotton tail complete the silhouette. A frosted ice-blue
 * glass collar and a hovering crystal star finish the Jellycat x visionOS look.
 * Every colour resolves from the Muse palette.
 */
import * as THREE from "three";
import type { MuseMaterialFinish } from "../../../../../packages/core/src/muse-3d/types.ts";
import type { MusePalette } from "./muse-tokens.ts";
import {
  SMALL_SHELL_OFFSETS,
  createFluffyBodyPart,
  createFluffyMaterials,
  sculptFleece,
  type FluffyMaterials,
} from "./muse-fur.ts";
import { createMuseProps } from "./muse-props.ts";

export interface MuseFigure {
  group: THREE.Group;
  headPivot: THREE.Group;
  earLeft: THREE.Group;
  earRight: THREE.Group;
  eyeLeft: THREE.Group;
  eyeRight: THREE.Group;
  happyEyeLeft: THREE.Mesh;
  happyEyeRight: THREE.Mesh;
  coreMesh: THREE.Mesh<THREE.ExtrudeGeometry, THREE.MeshPhysicalMaterial>;
  coreLight: THREE.PointLight;
  starPivot: THREE.Group;
  ringMesh: THREE.Mesh<THREE.TorusGeometry, THREE.MeshPhysicalMaterial>;
  ringPivot: THREE.Group;
  orbitalHalo: THREE.Mesh<THREE.TorusGeometry, THREE.MeshStandardMaterial>;
  particles: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>;
  armLeft: THREE.Group;
  armRight: THREE.Group;
  footLeft: THREE.Group;
  footRight: THREE.Group;
  tailPivot: THREE.Group;
  writingKeys: THREE.Group;
  thoughtBubbles: THREE.Group;
  shellMaterial: THREE.MeshPhysicalMaterial;
  dispose(): void;
}

type Keep = <T extends { dispose(): void }>(resource: T) => T;

const HEAD_RADIUS = 0.52;
const HEAD_CENTER_Y = 0.3;
const BODY_CENTER_Y = -0.42;
const EYE_X = 0.195;
const EYE_Y = -0.02;
const EYE_Z = 0.51;

function createEarGeometry(keep: Keep): THREE.LatheGeometry {
  const profile = [
    new THREE.Vector2(0.02, 0),
    new THREE.Vector2(0.085, 0.05),
    new THREE.Vector2(0.128, 0.16),
    new THREE.Vector2(0.122, 0.28),
    new THREE.Vector2(0.095, 0.38),
    new THREE.Vector2(0.052, 0.46),
    new THREE.Vector2(0.002, 0.52),
  ];
  return keep(new THREE.LatheGeometry(profile, 22));
}

function createEyeArcGeometry(keep: Keep): THREE.TubeGeometry {
  const curve = new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(-0.075, 0, 0),
    new THREE.Vector3(0, 0.07, 0),
    new THREE.Vector3(0.075, 0, 0),
  );
  return keep(new THREE.TubeGeometry(curve, 14, 0.01, 6, false));
}

function createMouthGeometry(side: 1 | -1, keep: Keep): THREE.TubeGeometry {
  // Each half droops softly through its middle and lifts at the outer corner,
  // meeting at a gentle centre dip: the classic warm omega smile.
  const curve = new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(0.062 * side, -0.112, 0.552),
    new THREE.Vector3(0.034 * side, -0.172, 0.554),
    new THREE.Vector3(0, -0.152, 0.552),
  );
  return keep(new THREE.TubeGeometry(curve, 12, 0.0075, 6, false));
}

function buildEar(
  side: 1 | -1,
  headPivot: THREE.Group,
  fur: FluffyMaterials,
  earGeometry: THREE.BufferGeometry,
  innerMaterial: THREE.Material,
): THREE.Group {
  const pivot = new THREE.Group();
  // Anchored at the front temple so the lop ear drapes down the cheek instead
  // of jutting out past the Motion Studio center panel.
  pivot.position.set(side * 0.27, 0.26, 0.32);
  const ear = createFluffyBodyPart(earGeometry, fur);
  ear.scale.set(1, 1, 0.6);
  pivot.add(ear);
  const inner = new THREE.Mesh(earGeometry, innerMaterial);
  inner.position.set(0, 0.07, 0.05);
  inner.scale.set(0.58, 0.78, 0.28);
  pivot.add(inner);
  headPivot.add(pivot);
  return pivot;
}

export function createMuseFigure(palette: MusePalette, finish: MuseMaterialFinish): MuseFigure {
  const disposables: Array<{ dispose(): void }> = [];
  const keep: Keep = (resource) => {
    disposables.push(resource);
    return resource;
  };

  const group = new THREE.Group();
  const fur = keep(createFluffyMaterials(palette, finish));
  const shellMaterial = fur.base;

  // One unified plump pear-cloud torso under a sculpted fleece surface.
  const bodyGeometry = keep(
    sculptFleece(new THREE.SphereGeometry(0.42, 44, 32), {
      amplitude: 0.028,
      lobes: 6,
      frontFlatten: 0.32,
    }),
  );
  const bodyPart = createFluffyBodyPart(bodyGeometry, fur);
  bodyPart.position.y = BODY_CENTER_Y;
  bodyPart.scale.set(1.02, 1.05, 0.94);
  group.add(bodyPart);

  const armGeometry = keep(new THREE.CapsuleGeometry(0.078, 0.13, 8, 16));
  const makeArm = (side: 1 | -1): THREE.Group => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.42, -0.3, 0.02);
    const arm = createFluffyBodyPart(armGeometry, fur, SMALL_SHELL_OFFSETS);
    arm.position.y = -0.05;
    arm.rotation.z = side * 0.18;
    pivot.add(arm);
    group.add(pivot);
    return pivot;
  };
  const armLeft = makeArm(-1);
  const armRight = makeArm(1);

  const footGeometry = keep(new THREE.SphereGeometry(0.1, 18, 14));
  const makeFoot = (side: 1 | -1): THREE.Group => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.17, -0.86, 0.1);
    const foot = createFluffyBodyPart(footGeometry, fur, SMALL_SHELL_OFFSETS);
    foot.scale.set(0.95, 0.8, 1.2);
    pivot.add(foot);
    group.add(pivot);
    return pivot;
  };
  const footLeft = makeFoot(-1);
  const footRight = makeFoot(1);

  const tailPivot = new THREE.Group();
  tailPivot.position.set(0, -0.4, -0.42);
  const tail = createFluffyBodyPart(
    keep(new THREE.SphereGeometry(0.14, 18, 14)),
    fur,
    SMALL_SHELL_OFFSETS,
  );
  tailPivot.add(tail);
  group.add(tailPivot);

  const headPivot = new THREE.Group();
  headPivot.position.y = HEAD_CENTER_Y;
  group.add(headPivot);

  const headGeometry = keep(
    sculptFleece(new THREE.SphereGeometry(HEAD_RADIUS, 48, 36), {
      amplitude: 0.03,
      lobes: 7,
      frontFlatten: 0.55,
    }),
  );
  const head = createFluffyBodyPart(headGeometry, fur);
  headPivot.add(head);

  // Cozy short-nap muzzle oval, seated flatter into the fleece head so the
  // velvet inset blends in with no harsh circular rim.
  const face = new THREE.Mesh(keep(new THREE.SphereGeometry(0.3, 32, 24)), fur.face);
  face.position.set(0, 0, 0.395);
  face.scale.set(1, 0.86, 0.48);
  headPivot.add(face);

  const innerEarMaterial = keep(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(palette.earInner),
      roughness: 0.55,
      sheen: 0.8,
      sheenColor: new THREE.Color(palette.earInner),
      emissive: new THREE.Color(palette.earInner),
      emissiveIntensity: 0.05,
    }),
  );
  const earGeometry = createEarGeometry(keep);
  const earLeft = buildEar(-1, headPivot, fur, earGeometry, innerEarMaterial);
  const earRight = buildEar(1, headPivot, fur, earGeometry, innerEarMaterial);

  const eyeMaterial = keep(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(palette.eyeIris),
      roughness: 0.06,
      metalness: 0,
      clearcoat: 1,
      clearcoatRoughness: 0.03,
      emissive: new THREE.Color(palette.eyeIris),
      emissiveIntensity: 0.18,
    }),
  );
  const pupilMaterial = keep(
    new THREE.MeshStandardMaterial({ color: new THREE.Color(palette.visor), roughness: 0.25 }),
  );
  const catchMaterial = keep(
    new THREE.MeshBasicMaterial({ color: new THREE.Color(palette.porcelain), toneMapped: false }),
  );
  const irisGeometry = keep(new THREE.SphereGeometry(0.095, 28, 20));
  const pupilGeometry = keep(new THREE.SphereGeometry(0.05, 20, 16));
  const bigCatchGeometry = keep(new THREE.SphereGeometry(0.026, 14, 12));
  const smallCatchGeometry = keep(new THREE.SphereGeometry(0.012, 12, 10));
  const arcGeometry = createEyeArcGeometry(keep);
  const arcMaterial = keep(
    new THREE.MeshStandardMaterial({ color: new THREE.Color(palette.eyeIris), roughness: 0.42 }),
  );

  const makeEye = (side: 1 | -1, arc: boolean): { eye: THREE.Group; arc: THREE.Mesh } => {
    const holder = new THREE.Group();
    holder.position.set(side * EYE_X, EYE_Y, EYE_Z);
    const iris = new THREE.Mesh(irisGeometry, eyeMaterial);
    iris.scale.set(1, 1.08, 0.62);
    holder.add(iris);
    const pupil = new THREE.Mesh(pupilGeometry, pupilMaterial);
    pupil.position.set(0, 0.002, 0.045);
    pupil.scale.set(1, 1.05, 0.6);
    holder.add(pupil);
    const bigCatch = new THREE.Mesh(bigCatchGeometry, catchMaterial);
    bigCatch.position.set(-0.032, 0.036, 0.09);
    holder.add(bigCatch);
    const smallCatch = new THREE.Mesh(smallCatchGeometry, catchMaterial);
    smallCatch.position.set(0.03, -0.032, 0.092);
    holder.add(smallCatch);
    headPivot.add(holder);
    const happyArc = new THREE.Mesh(arcGeometry, arcMaterial);
    happyArc.position.set(side * EYE_X, EYE_Y + 0.02, EYE_Z + 0.04);
    happyArc.visible = arc;
    headPivot.add(happyArc);
    return { eye: holder, arc: happyArc };
  };
  const leftEye = makeEye(-1, false);
  const rightEye = makeEye(1, false);

  const blushGeometry = keep(new THREE.SphereGeometry(0.085, 16, 14));
  const blushMaterial = keep(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(palette.blush),
      emissive: new THREE.Color(palette.blush),
      emissiveIntensity: 0.14,
      roughness: 0.95,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    }),
  );
  for (const side of [-1, 1] as const) {
    const cheek = new THREE.Mesh(blushGeometry, blushMaterial);
    // Ride just proud of the fleece surface at this cheek offset so the rose
    // glow is not swallowed by the outer fur shells.
    cheek.position.set(side * 0.28, -0.1, 0.49);
    cheek.scale.set(1.5, 0.95, 0.42);
    headPivot.add(cheek);
  }

  const noseMaterial = keep(
    new THREE.MeshStandardMaterial({ color: new THREE.Color(palette.nose), roughness: 0.5 }),
  );
  const nose = new THREE.Mesh(keep(new THREE.SphereGeometry(0.024, 18, 14)), noseMaterial);
  // Sit the button on the sculpted muzzle surface (face front ~0.556 here) so
  // it reads as a rounded nose, not a hidden bead behind the fur shells.
  nose.position.set(0, -0.085, 0.56);
  nose.scale.set(1.25, 0.85, 0.75);
  headPivot.add(nose);

  const mouthLeft = new THREE.Mesh(createMouthGeometry(-1, keep), noseMaterial);
  const mouthRight = new THREE.Mesh(createMouthGeometry(1, keep), noseMaterial);
  headPivot.add(mouthLeft, mouthRight);

  const props = createMuseProps(palette, keep);
  group.add(
    props.ringPivot,
    props.starPivot,
    props.orbitalHalo,
    props.particles,
    props.writingKeys,
  );
  headPivot.add(props.thoughtBubbles);

  return {
    group,
    headPivot,
    earLeft,
    earRight,
    eyeLeft: leftEye.eye,
    eyeRight: rightEye.eye,
    happyEyeLeft: leftEye.arc,
    happyEyeRight: rightEye.arc,
    coreMesh: props.coreMesh,
    coreLight: props.coreLight,
    starPivot: props.starPivot,
    ringMesh: props.ringMesh,
    ringPivot: props.ringPivot,
    orbitalHalo: props.orbitalHalo,
    particles: props.particles,
    armLeft,
    armRight,
    footLeft,
    footRight,
    tailPivot,
    writingKeys: props.writingKeys,
    thoughtBubbles: props.thoughtBubbles,
    shellMaterial,
    dispose() {
      for (const resource of disposables) resource.dispose();
    },
  };
}
