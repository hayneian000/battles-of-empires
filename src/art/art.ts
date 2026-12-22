// Procedural troop art for battles-of-empires.
// Local space matches the game: soldier faces -Z, feet at y=0, ~1.95 tall
// before the game's 1.16 render scale. Proportions are deliberately heroic:
// big head/hat, wide coat block, oversized weapon - readable at battle zoom.
import * as THREE from 'three';
import { P, MAT, mergeParts, meshOf, shade, mulberry32, triCount, type Part } from './geo';
import { KITS, SKIN_TONES, type Kit, type HatKind, type ShieldKind } from './kits';
import { buildWeapon } from './equipment';

export type Pose = 'stand' | 'idle' | 'march' | 'aim' | 'fire' | 'reload' | 'melee' | 'thrust' | 'point' | 'rout' | 'fall' | 'charge' | 'seated';

const STEEL = 0xb9bec6, STEEL_D = 0x8b929c, GOLD = 0xd8b95a, LEATHER = 0x5d4630, WOOD = 0x7a5a38;

// ---------------------------------------------------------------- hats
export function hatParts(kind: HatKind, color: number, facings: number): Part[] {
  switch (kind) {
    case 'galea': return [
      P.sphere(0.24, color, { y: 0.06, sy: 0.82 }, 12, 9),
      P.box(0.4, 0.05, 0.34, shade(color, 0.85), { y: -0.02, z: 0.14, rx: 0.5 }),       // neck guard
      P.box(0.44, 0.04, 0.2, shade(color, 0.9), { y: 0.1, z: -0.2, rx: -0.25 }),        // brow guard
      P.sphere(0.07, shade(color, 1.1), { y: 0.26 }),                                     // knob
    ];
    case 'galeaCrest': return [
      ...hatParts('galea', color, facings),
      P.box(0.56, 0.2, 0.07, 0xa82c26, { y: 0.34 }),                                      // transverse crest
      P.box(0.56, 0.07, 0.09, GOLD, { y: 0.23 }),
    ];
    case 'dacianCap': return [
      P.cone(0.23, 0.42, color, { y: 0.2, rz: 0.16, rx: -0.1 }, 10),
      P.torus(0.21, 0.05, shade(color, 0.8), { y: 0.02, rx: Math.PI / 2 }),
    ];
    case 'kettle': return [
      P.sphere(0.23, color, { y: 0.08, sy: 0.8 }, 12, 9),
      P.cyl(0.36, 0.38, 0.045, shade(color, 0.88), { y: 0.02 }, 14),                     // wide brim
    ];
    case 'greatHelm': return [
      P.cyl(0.24, 0.26, 0.46, color, { y: 0.1 }, 12),
      P.box(0.3, 0.045, 0.03, 0x1c1c20, { y: 0.16, z: -0.245 }),                         // eye slit
      P.box(0.045, 0.3, 0.03, 0x1c1c20, { y: 0.02, z: -0.25 }),
      P.cyl(0.27, 0.27, 0.06, GOLD, { y: 0.34 }, 12),
    ];
    case 'cap': return [
      P.sphere(0.23, color, { y: 0.07, sy: 0.78 }, 11, 8),
      P.torus(0.215, 0.045, shade(color, 0.75), { y: 0.0, rx: Math.PI / 2 }),
    ];
    case 'furCap': return [
      P.cyl(0.23, 0.25, 0.34, color, { y: 0.14, jitter: 0.25 }, 11),
      P.sphere(0.23, shade(color, 1.12), { y: 0.31, sy: 0.55, jitter: 0.25 }, 11, 8),
      P.sphere(0.055, 0xc93a30, { y: 0.16, z: -0.24 }),                                  // jewel/brooch
    ];
    case 'janissary': return [
      P.cyl(0.17, 0.21, 0.58, color, { y: 0.3 }, 11),                                    // tall bork
      P.box(0.2, 0.5, 0.05, shade(color, 0.92), { y: 0.08, z: 0.2, rx: 0.12 }),          // back flap
      P.torus(0.2, 0.05, GOLD, { y: 0.04, rx: Math.PI / 2 }),
      P.sphere(0.06, GOLD, { y: 0.62 }),
    ];
    case 'turban': return [
      P.sphere(0.26, color, { y: 0.1, sy: 0.8 }, 12, 9),
      P.torus(0.23, 0.075, shade(color, 0.9), { y: 0.05, rx: Math.PI / 2, rz: 0.15 }),
      P.cone(0.09, 0.24, facings, { y: 0.34 }, 8),
    ];
    case 'tricorn': return [
      P.cyl(0.2, 0.22, 0.2, color, { y: 0.14 }, 11),
      P.cyl(0.4, 0.42, 0.05, shade(color, 0.92), { y: 0.05, sz: 0.82 }, 14),             // brim
      P.box(0.78, 0.16, 0.06, color, { y: 0.12, z: -0.3, rx: -0.5 }),                    // cocked front
      P.box(0.06, 0.16, 0.6, color, { x: -0.36, y: 0.12, rz: 0.5 }),
      P.box(0.06, 0.16, 0.6, color, { x: 0.36, y: 0.12, rz: -0.5 }),
      P.sphere(0.055, facings, { x: -0.3, y: 0.16, z: -0.18 }),                          // cockade
    ];
    case 'mitre': return [
      P.taper(0.3, 0.42, 0.58, color, { y: 0.32, sz: 0.72 }),
      P.box(0.34, 0.4, 0.04, GOLD, { y: 0.34, z: -0.17 }),                               // front plate
      P.sphere(0.07, facings, { y: 0.66 }),
    ];
    case 'shako': return [
      P.cyl(0.21, 0.19, 0.36, color, { y: 0.2 }, 12),
      P.box(0.3, 0.04, 0.18, 0x1c1c20, { y: 0.05, z: -0.24 }),                           // peak
      P.sphere(0.06, GOLD, { y: 0.24, z: -0.2 }),
    ];
    case 'busby': return [
      P.cyl(0.22, 0.24, 0.38, color, { y: 0.2, jitter: 0.3 }, 11),
      P.box(0.16, 0.34, 0.05, facings, { x: 0.24, y: 0.02, rz: 0.1 }),                   // hanging bag
      P.sphere(0.06, GOLD, { y: 0.42 }),
    ];
    case 'cuirassHelm': return [
      P.sphere(0.24, color, { y: 0.08, sy: 0.85 }, 12, 9),
      P.box(0.07, 0.2, 0.52, shade(color, 0.8), { y: 0.3 }),                             // comb
      P.box(0.42, 0.05, 0.3, shade(color, 0.88), { y: 0.0, z: 0.16, rx: 0.45 }),
      P.box(0.36, 0.04, 0.16, shade(color, 0.92), { y: 0.08, z: -0.22, rx: -0.2 }),
    ];
    case 'kepi': return [
      P.cyl(0.22, 0.2, 0.26, color, { y: 0.16 }, 12),
      P.cyl(0.225, 0.225, 0.09, facings, { y: 0.06 }, 12),                               // red band
      P.box(0.3, 0.04, 0.18, 0x1c1c20, { y: 0.03, z: -0.24 }),
    ];
    case 'fez': return [
      P.cyl(0.19, 0.22, 0.34, color, { y: 0.2 }, 12),
      P.cyl(0.02, 0.02, 0.2, 0x26221e, { x: 0.16, y: 0.3, rz: 0.35 }, 6),                // tassel cord
      P.sphere(0.05, 0x26221e, { x: 0.2, y: 0.18 }),
    ];
    case 'hood': return [
      P.cone(0.27, 0.5, color, { y: 0.16, rx: 0.12 }, 11),
      P.torus(0.22, 0.05, shade(color, 0.8), { y: -0.02, rx: Math.PI / 2 }),
    ];
  }
}

// ---------------------------------------------------------------- shields
export function buildShield(kind: ShieldKind, color: number): THREE.Group {
  const g = new THREE.Group();
  if (kind === 'none') return g;
  const parts: Part[] = [];
  if (kind === 'scutum') {
    // curved shell, wings + boss + rim: the Roman wall
    parts.push(P.shell(0.85, 1.32, 0.95, color, { y: 0.68, z: 0.62, ry: Math.PI, jitter: 0.08 }));
    parts.push(P.shell(0.87, 0.1, 0.95, GOLD, { y: 1.32, z: 0.62, ry: Math.PI }));
    parts.push(P.shell(0.87, 0.1, 0.95, GOLD, { y: 0.05, z: 0.62, ry: Math.PI }));
    parts.push(P.sphere(0.13, GOLD, { y: 0.68, z: -0.24, sz: 0.55 }));
    for (const s of [-1, 1]) {
      parts.push(P.box(0.34, 0.09, 0.04, GOLD, { x: s * 0.22, y: 0.95, z: -0.2, rz: s * -0.5, ry: s * 0.35 }));
      parts.push(P.box(0.34, 0.09, 0.04, GOLD, { x: s * 0.22, y: 0.42, z: -0.2, rz: s * 0.5, ry: s * 0.35 }));
      parts.push(P.box(0.07, 0.5, 0.04, shade(color, 1.25), { x: s * 0.3, y: 0.68, z: -0.17, ry: s * 0.4 }));
    }
  } else if (kind === 'round') {
    parts.push(P.cyl(0.46, 0.46, 0.07, color, { y: 0.85, rx: Math.PI / 2, jitter: 0.1 }, 16));
    parts.push(P.torus(0.46, 0.035, shade(color, 0.7), { y: 0.85 }));
    parts.push(P.sphere(0.14, STEEL, { y: 0.85, z: -0.06, sz: 0.6 }));
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.4;
      parts.push(P.box(0.1, 0.34, 0.03, shade(color, 1.3),
        { x: Math.cos(a) * 0.27, y: 0.85 + Math.sin(a) * 0.27, z: -0.045, rz: a + Math.PI / 2 }));
    }
  } else if (kind === 'kite') {
    const shape = new THREE.Shape();
    shape.moveTo(-0.34, 0.55); shape.lineTo(0.34, 0.55); shape.lineTo(0.32, -0.1);
    shape.quadraticCurveTo(0.3, -0.55, 0, -0.85);
    shape.quadraticCurveTo(-0.3, -0.55, -0.32, -0.1); shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.07, bevelEnabled: false });
    parts.push({ geo, color, y: 0.95, z: -0.04, jitter: 0.06 });
    parts.push(P.box(0.13, 1.15, 0.04, 0xe8e2d2, { y: 0.82, z: -0.09 }));
    parts.push(P.box(0.56, 0.13, 0.04, 0xe8e2d2, { y: 1.18, z: -0.09 }));
    parts.push(P.sphere(0.09, GOLD, { y: 1.18, z: -0.12, sz: 0.6 }));
  } else if (kind === 'pavise') {
    parts.push(P.box(0.78, 1.42, 0.09, color, { y: 0.72, jitter: 0.14 }));
    parts.push(P.box(0.12, 1.42, 0.05, shade(color, 0.72), { y: 0.72, z: -0.06 }));
    parts.push(P.box(0.78, 0.16, 0.05, shade(color, 1.2), { y: 1.28, z: -0.06 }));
    parts.push(P.box(0.5, 0.5, 0.04, 0xe8e2d2, { y: 0.95, z: -0.07, rz: Math.PI / 4 }));
  }
  const m = meshOf(parts, MAT.vc, 31);
  m.material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, flatShading: true, side: THREE.DoubleSide });
  g.add(m);
  return g;
}

// ---------------------------------------------------------------- body parts
function torsoParts(kit: Kit, coat: number): Part[] {
  const parts: Part[] = [];
  const f = kit.facings;
  // coat body: wide shoulders tapering to waist, skirt flare below belt
  parts.push(P.taper(0.64, 0.5, 0.62, coat, { y: 0.31, sz: 0.62, jitter: 0.05 }));
  parts.push(P.taper(0.52, 0.66, 0.34, shade(coat, 0.94), { y: -0.14, sz: 0.66, jitter: 0.05 })); // skirt/tunic
  parts.push(P.box(0.54, 0.11, 0.36, LEATHER, { y: 0.02 }));                                        // belt
  parts.push(P.box(0.14, 0.09, 0.04, GOLD, { y: 0.02, z: -0.19 }));                                 // buckle
  if (kit.armor === 'lorica') {
    for (let i = 0; i < 4; i++)
      parts.push(P.taper(0.68 - i * 0.015, 0.7 - i * 0.015, 0.13, i % 2 ? STEEL_D : STEEL,
        { y: 0.52 - i * 0.14, sz: 0.66 }));
    parts.push(P.box(0.5, 0.1, 0.4, LEATHER, { y: -0.3 }));                                         // pteruges base
    for (let i = -2; i <= 2; i++)
      parts.push(P.box(0.09, 0.26, 0.04, shade(LEATHER, 1.15), { x: i * 0.11, y: -0.42, z: -0.18 }));
  } else if (kit.armor === 'mail') {
    parts.push(P.taper(0.67, 0.54, 0.6, 0x7d848e, { y: 0.32, sz: 0.64, jitter: 0.22 }));
    parts.push(P.taper(0.55, 0.64, 0.3, 0x6e757f, { y: -0.12, sz: 0.66, jitter: 0.22 }));
  } else if (kit.armor === 'plate' || kit.armor === 'cuirass') {
    const pc = kit.armor === 'cuirass' ? 0xcdd2da : STEEL;
    parts.push(P.sphere(0.36, pc, { y: 0.34, sx: 0.95, sy: 1.05, sz: 0.62 }, 12, 10));               // breastplate
    parts.push(P.box(0.05, 0.55, 0.05, shade(pc, 0.82), { y: 0.34, z: -0.22 }));                    // central ridge
    parts.push(P.torus(0.3, 0.045, GOLD, { y: 0.58, rx: Math.PI / 2, sz: 0.7 }));                   // gorget trim
    for (const s of [-1, 1])
      parts.push(P.sphere(0.17, pc, { x: s * 0.36, y: 0.56, sy: 0.8 }, 10, 8));                     // pauldrons
  } else if (kit.armor === 'coat') {
    for (const s of [-1, 1])
      parts.push(P.box(0.17, 0.5, 0.05, f, { x: s * 0.14, y: 0.34, z: -0.2, rz: s * 0.18 }));       // lapels
    for (let i = 0; i < 4; i++)
      parts.push(P.sphere(0.035, GOLD, { y: 0.5 - i * 0.13, z: -0.215 }));
    parts.push(P.box(0.4, 0.1, 0.34, f, { y: 0.63 }));                                              // collar
  }
  if (kit.crossbelt) {
    parts.push(P.box(0.13, 0.85, 0.04, 0xf2ecdc, { y: 0.3, z: -0.215, rz: 0.62 }));                 // white crossbelt
    parts.push(P.box(0.2, 0.24, 0.1, 0x2b2620, { x: 0.3, y: -0.02, z: 0.12 }));                     // cartridge box
  }
  if (kit.cloak !== undefined) {
    parts.push(P.taper(0.55, 0.85, 1.05, kit.cloak, { y: 0.05, z: 0.3, sz: 0.34, rx: 0.1, jitter: 0.08 }));
    parts.push(P.torus(0.26, 0.07, shade(kit.cloak, 1.5), { y: 0.62, rx: Math.PI / 2, sz: 0.75 })); // fur collar
  }
  // sash for hajduk / janissary flavor
  if (kit.id === 'hajduk' || kit.id === 'janissary')
    parts.push(P.box(0.56, 0.16, 0.38, kit.id === 'hajduk' ? 0xa82c26 : 0xc9a24b, { y: 0.1, rz: 0.06 }));
  return parts;
}

function armMesh(kit: Kit, coat: number, skin: number, side: 1 | -1): { shoulder: THREE.Group; elbow: THREE.Group; hand: THREE.Group } {
  const shoulder = new THREE.Group();
  const upper = meshOf([
    P.cyl(0.105, 0.09, 0.36, coat, { y: -0.16, jitter: 0.05 }, 8),
    P.sphere(0.13, coat, { y: 0.0 }, 9, 7),
  ]);
  shoulder.add(upper);
  const elbow = new THREE.Group();
  elbow.position.y = -0.34;
  const fore = meshOf([
    P.cyl(0.085, 0.075, 0.32, coat, { y: -0.14 }, 8),
    P.cyl(0.11, 0.1, 0.13, kit.facings, { y: -0.3 }, 9),                                            // cuff
    P.sphere(0.085, skin, { y: -0.42, sz: 1.15 }, 8, 7),                                            // hand
  ]);
  elbow.add(fore);
  const hand = new THREE.Group();
  hand.position.y = -0.44;
  elbow.add(hand);
  shoulder.add(elbow);
  shoulder.position.set(side * 0.37, 1.46, 0);
  shoulder.rotation.z = side * -0.12;
  return { shoulder, elbow, hand };
}

function legMesh(kit: Kit, side: 1 | -1): { hip: THREE.Group; knee: THREE.Group } {
  const hip = new THREE.Group();
  const boot = kit.armor === 'plate' || kit.armor === 'cuirass' ? STEEL_D : 0x33291f;
  const thigh = meshOf([
    P.cyl(0.125, 0.1, 0.42, kit.legs, { y: -0.2, jitter: 0.05 }, 8),
  ]);
  hip.add(thigh);
  const knee = new THREE.Group();
  knee.position.y = -0.42;
  const shin = meshOf([
    P.cyl(0.095, 0.08, 0.38, kit.mounted ? 0x2e2620 : kit.legs, { y: -0.17 }, 8),                   // boot top if mounted
    P.box(0.15, 0.09, 0.3, boot, { y: -0.38, z: -0.06 }),                                           // foot, toe -Z
  ]);
  knee.add(shin);
  hip.add(knee);
  hip.position.set(side * 0.15, 0.84, 0);
  return { hip, knee };
}

export interface SoldierRig {
  group: THREE.Group;
  kit: Kit;
  setPose: (pose: Pose, t?: number) => void;
}

export function buildSoldier(kit: Kit, opts: { pose?: Pose; seed?: number; variant?: number } = {}): SoldierRig {
  const rng = mulberry32(opts.seed ?? 42);
  const variant = opts.variant ?? rng();
  const coat = shade(kit.coat, 0.88 + variant * 0.24);
  const skin = SKIN_TONES[Math.floor(rng() * SKIN_TONES.length)];
  const g = new THREE.Group();

  const torso = meshOf(torsoParts(kit, coat), MAT.vc, 11);
  torso.position.y = 0.86;
  g.add(torso);

  const headG = new THREE.Group();
  headG.position.y = 1.66;
  const headParts: Part[] = [
    P.sphere(0.21, skin, { sy: 1.08 }, 12, 10),
    P.box(0.07, 0.1, 0.07, shade(skin, 0.92), { y: -0.03, z: -0.2 }),                               // nose
    P.box(0.045, 0.045, 0.03, 0x241d18, { x: -0.075, y: 0.04, z: -0.19 }),                          // eyes
    P.box(0.045, 0.045, 0.03, 0x241d18, { x: 0.075, y: 0.04, z: -0.19 }),
  ];
  if (kit.id === 'vlad' || kit.id === 'stephen' || kit.id === 'hajduk' || kit.id === 'falxman')
    headParts.push(P.sphere(0.17, 0x2c2119, { y: -0.13, z: -0.07, sy: 0.85, sz: 0.8 }, 10, 8));      // beard
  const head = meshOf(headParts, MAT.vcSmooth, 13);
  headG.add(head);
  const hat = meshOf(hatParts(kit.hat, kit.hatColor, kit.facings), MAT.vc, 17);
  hat.position.y = 0.1;
  headG.add(hat);
  g.add(headG);

  const armL = armMesh(kit, coat, skin, -1);
  const armR = armMesh(kit, coat, skin, 1);
  g.add(armL.shoulder, armR.shoulder);
  const legL = legMesh(kit, -1);
  const legR = legMesh(kit, 1);
  g.add(legL.hip, legR.hip);

  const weapon = buildWeapon(kit.weapon);
  if (kit.weapon === 'falx') weapon.scale.setScalar(1.4);
  if (kit.weapon === 'gladius' || kit.weapon === 'saber') weapon.scale.setScalar(1.2);
  armR.hand.add(weapon);

  let shield: THREE.Group | null = null;
  if (kit.shield !== 'none') {
    shield = buildShield(kit.shield, kit.shieldColor);
    shield.position.set(-0.46, 0.02, -0.3);
    shield.rotation.y = 0.22;
    g.add(shield);
  }
  if (kit.scale) g.scale.setScalar(kit.scale);

  const rig: SoldierRig = {
    group: g, kit,
    setPose(pose: Pose, t = 0) {
      // reset
      g.rotation.set(0, 0, 0); g.position.y = 0;
      armL.shoulder.rotation.set(0, 0, 0.12); armR.shoulder.rotation.set(0, 0, -0.12);
      armL.elbow.rotation.set(-0.15, 0, 0); armR.elbow.rotation.set(-0.15, 0, 0);
      legL.hip.rotation.set(0, 0, 0.03); legR.hip.rotation.set(0, 0, -0.03);
      legL.knee.rotation.set(0, 0, 0); legR.knee.rotation.set(0, 0, 0);
      weapon.rotation.set(0, 0, 0); weapon.position.set(0, 0, 0);
      headG.rotation.set(0, 0, 0);
      const gun = kit.weapon === 'musket' || kit.weapon === 'rifle' || kit.weapon === 'handgun';
      const bladed = kit.weapon === 'saber' || kit.weapon === 'sword' ||
        kit.weapon === 'gladius' || kit.weapon === 'falx' || kit.weapon === 'axe';
      // Weapon orientation convention (round 2 fix - Ian: "swords are backwards"):
      // weapons are built blade-up along +Y, flat width along X, soldier faces -Z.
      // A blade angle A is the total X-rotation of the blade axis in body space:
      // A=0 blade up, A=-PI/2 point forward (-Z), A=+0.5 up-back (raised guard),
      // A=-2.1 down-forward (end of a chop). The arm chain contributes
      // B = shoulder.x + elbow.x, so the grip rotation is A-B. The extra
      // rotation.y = PI/2 (Euler XYZ composes Rx*Ry) rolls the blade flat into
      // the swing plane so the cutting edge (+X local: saber convex edge, falx
      // inner hook) leads the swing instead of pointing sideways.
      const setBlade = (A: number) => {
        const B = armR.shoulder.rotation.x + armR.elbow.rotation.x;
        weapon.rotation.set(A - B, Math.PI / 2, 0);
      };
      switch (pose) {
        case 'stand':
          if (gun) { armR.shoulder.rotation.x = 0.25; weapon.rotation.z = 0.12; }                    // shouldered
          else if (kit.weapon === 'falx') {
            armR.shoulder.rotation.x = 2.55; armR.elbow.rotation.x = 0.45;
            setBlade(0.55);                                                                          // hook raised, curving forward
          }
          else if (bladed) setBlade(0.4);                                                            // blade up, slight back tilt
          else if (kit.weapon === 'bow') { armL.shoulder.rotation.x = 0.5; weapon.rotation.z = 0.2; }
          break;
        case 'idle': {
          const br = Math.sin(t * 1.7) * 0.03;
          armL.shoulder.rotation.x = br; armR.shoulder.rotation.x = gun ? 0.25 : -br;
          headG.rotation.y = Math.sin(t * 0.45) * 0.22;
          if (gun) { weapon.rotation.x = -0.1; weapon.position.y = 0.6; }
          else if (bladed) setBlade(0.4 + br);
          g.position.y = Math.abs(Math.sin(t * 1.7)) * 0.012;
          break;
        }
        case 'point':
          armR.shoulder.rotation.set(1.5, 0, -0.15); armR.elbow.rotation.x = 0.05;
          setBlade(-Math.PI / 2);                                                                    // point forward, edge down
          headG.rotation.y = -0.15;
          break;
        case 'fire':
          // aim pose + recoil kick (t = seconds since shot, decays)
          armL.shoulder.rotation.set(1.25, 0, 0.45); armL.elbow.rotation.x = 0.5;
          armR.shoulder.rotation.set(1.05, 0, -0.35); armR.elbow.rotation.x = 0.9;
          weapon.rotation.x = -Math.PI / 2 - 1.95 + 0.04 + Math.exp(-t * 9) * 0.22;
          weapon.position.set(-0.18, 0.32 + Math.exp(-t * 9) * 0.05, -0.1 + Math.exp(-t * 9) * 0.12);
          headG.rotation.y = 0.35;
          g.rotation.y = 0.3; g.rotation.x = Math.exp(-t * 9) * 0.05;
          break;
        case 'thrust': {
          const s = Math.sin(t * 6);
          armR.shoulder.rotation.x = 1.35 + s * 0.35;
          armR.elbow.rotation.x = 0.25 - s * 0.2;
          armL.shoulder.rotation.x = 0.9 - s * 0.3;
          setBlade(-Math.PI / 2);                                                                    // point stays forward all cycle
          legL.hip.rotation.x = 0.5; legR.hip.rotation.x = -0.4;
          g.rotation.x = -0.12 - Math.max(0, s) * 0.08;
          break;
        }
        case 'march': {
          // Locomotion phase (round 2 fix - Ian: "march in reverse"): soldier
          // faces -Z and travels -Z. Hip angle theta>0 swings the foot forward
          // (-Z). During stance the foot must travel BACKWARD (+Z) relative to
          // the body, so theta decreases through zero: theta = -A*sin(wt).
          // Knee flexes (shin back, negative x) during the forward swing.
          // Stride: A=0.62, leg ~0.84 -> ~1.96 units/cycle at w=7.5 -> the
          // body must translate ~2.34 units/s to match (no moonwalking).
          const ph = t * 7.5, s = Math.sin(ph), c = Math.cos(ph);
          legL.hip.rotation.x = -s * 0.62; legR.hip.rotation.x = s * 0.62;
          legL.knee.rotation.x = -Math.max(0, -c) * 0.75;
          legR.knee.rotation.x = -Math.max(0, c) * 0.75;
          armL.shoulder.rotation.x = s * 0.55;                                                       // counter-swing vs left leg
          armR.shoulder.rotation.x = gun ? 0.25 : -s * 0.55;
          g.position.y = 0.02 + Math.abs(c) * 0.045;                                                 // high at passing, low at double support
          if (gun) { weapon.rotation.x = -0.12; weapon.position.y = 0.62; } // shouldered, barrel above head
          else if (kit.weapon === 'falx') {
            armR.shoulder.rotation.x = 2.55; armR.elbow.rotation.x = 0.45;
            setBlade(0.55 + s * 0.06);
          }
          else if (bladed) setBlade(0.45 + s * 0.08);                                                // carried blade-up
          break;
        }
        case 'aim':
          if (kit.weapon === 'bow') {
            armL.shoulder.rotation.set(1.5, 0, 0.5); armL.elbow.rotation.x = 0;
            armR.shoulder.rotation.set(1.35, 0, -0.9); armR.elbow.rotation.x = 0.6 + Math.min(1, (t % 2.4) / 1.6) * 1.35; // draw over time, loose at cycle end
            weapon.rotation.set(0, Math.PI / 2, 0);
            // bow goes to left hand visually via rotation trick: keep in right, angled
            weapon.position.set(-0.55, 0.25, -0.35);
          } else if (gun || kit.weapon === 'crossbow') {
            armL.shoulder.rotation.set(1.25, 0, 0.45); armL.elbow.rotation.x = 0.5;
            armR.shoulder.rotation.set(1.05, 0, -0.35); armR.elbow.rotation.x = 0.9;
            weapon.rotation.x = -Math.PI / 2 - 1.95 + 0.04; // cancel shoulder+elbow so barrel ends horizontal
            weapon.position.set(-0.18, 0.32, -0.1);
            headG.rotation.y = 0.35;
          } else {
            armR.shoulder.rotation.x = 2.6; armR.elbow.rotation.x = 0.5;
            if (bladed) setBlade(0.6);                                                               // raised guard, blade up-back
          }
          g.rotation.y = 0.3;
          break;
        case 'reload':
          armL.shoulder.rotation.set(0.85, 0, 0.3); armL.elbow.rotation.x = 0.4;
          armR.shoulder.rotation.x = 1.9 + Math.sin(t * 5) * 0.55;                                   // ramming
          armR.elbow.rotation.x = 0.3;
          weapon.rotation.x = 0.1; weapon.position.set(-0.3, -0.55, -0.42);
          headG.rotation.x = 0.3;
          break;
        case 'melee': {
          // Overhead chop choreographed by blade angle, not just arm angle:
          // u=+1 windup (arm up-back, blade up-back A=+0.6), u=-1 strike
          // (arm forward, blade down-forward A=-2.1, edge leading). Previously
          // the weapon had no grip rotation, so the blade trailed behind the
          // hand pointing back at the soldier - the backwards sword Ian saw.
          const u = Math.sin(t * 7);
          armR.shoulder.rotation.x = 2.0 + u * 0.9;
          armR.elbow.rotation.x = 0.45 + Math.max(0, u) * 0.3;
          armL.shoulder.rotation.x = 0.7 - u * 0.4;
          const A = -0.75 + u * 1.35;
          if (bladed) setBlade(A);
          else if (gun) weapon.rotation.x = A - (armR.shoulder.rotation.x + armR.elbow.rotation.x); // bayonet/butt stroke, point leading
          else if (kit.weapon === 'spear' || kit.weapon === 'lance' || kit.weapon === 'pilum')
            weapon.rotation.x = (-1.25 + u * 0.3) - (armR.shoulder.rotation.x + armR.elbow.rotation.x);
          legL.hip.rotation.x = 0.45; legR.hip.rotation.x = -0.35;
          legL.knee.rotation.x = -0.25;
          g.rotation.x = -0.08 - Math.max(0, -u) * 0.12;                                             // lean into the chop
          break;
        }
        case 'rout': {
          // Same phase convention as march, bigger amplitude: feet push
          // backward relative to travel, knees flex on the forward swing.
          const ph = t * 11, s = Math.sin(ph), c = Math.cos(ph);
          legL.hip.rotation.x = -s * 0.95; legR.hip.rotation.x = s * 0.95;
          legL.knee.rotation.x = -Math.max(0, -c) * 1.15;
          legR.knee.rotation.x = -Math.max(0, c) * 1.15;
          armL.shoulder.rotation.x = s * 0.9; armR.shoulder.rotation.x = -s * 0.9;
          if (bladed) setBlade(0.95);                                                                // blade trails up-back
          else weapon.rotation.z = 0.9;
          g.rotation.x = -0.32;
          g.position.y = 0.03 + Math.abs(c) * 0.08;
          break;
        }
        case 'fall':
          g.rotation.x = -Math.PI / 2 * 0.94;
          g.position.y = 0.28;
          armL.shoulder.rotation.x = 2.8; armR.shoulder.rotation.x = 0.4;
          legL.hip.rotation.x = 0.2; legR.hip.rotation.x = -0.15;
          weapon.rotation.z = 1.3;
          break;
        case 'charge': {
          armR.shoulder.rotation.set(1.25, 0, -0.25); armR.elbow.rotation.x = 0.25;
          const B = armR.shoulder.rotation.x + armR.elbow.rotation.x;
          if (kit.weapon === 'lance' || kit.weapon === 'spear')
            weapon.rotation.x = (-Math.PI / 2 + 0.14) - B;                                           // couched: point forward, slight rise
          else if (bladed) setBlade(-0.85);                                                          // saber/sword point forward-up, edge down-forward
          armL.shoulder.rotation.x = 0.55;
          g.rotation.x = -0.18;
          if (kit.mounted) {                                                                         // rider legs stay in stirrups
            legL.hip.rotation.set(1.15, 0, 0.42); legR.hip.rotation.set(1.15, 0, -0.42);
            legL.knee.rotation.x = -1.25; legR.knee.rotation.x = -1.25;
          }
          break;
        }
        case 'seated':
          legL.hip.rotation.set(1.15, 0, 0.42); legR.hip.rotation.set(1.15, 0, -0.42);
          legL.knee.rotation.x = -1.25; legR.knee.rotation.x = -1.25;
          if (kit.weapon === 'lance') { armR.shoulder.rotation.x = 0.35; }                           // lance carried upright - was already correct
          else if (bladed) {
            armR.shoulder.rotation.x = 2.45; armR.elbow.rotation.x = 0.35;
            setBlade(0.35);                                                                          // raised saber/sword, blade up (was down-back)
          }
          armL.shoulder.rotation.x = 0.6; armL.elbow.rotation.x = 0.7;                               // reins hand
          break;
      }
      if (shield) shield.visible = pose !== 'fall';
    },
  };
  rig.setPose(opts.pose ?? 'stand');
  return rig;
}

// ---------------------------------------------------------------- horse + rider
export interface HorseRig { group: THREE.Group; setGait: (gait: 'stand' | 'gallop', t?: number) => void; }

export function buildHorse(kit: Kit, opts: { rider?: boolean; seed?: number; riderPose?: Pose } = {}): HorseRig {
  const rng = mulberry32(opts.seed ?? 5);
  const coat = shade(kit.horse ?? 0x6b4a2e, 0.88 + rng() * 0.24);
  const dark = shade(coat, 0.55);
  const g = new THREE.Group();
  const body = meshOf([
    P.sphere(0.62, coat, { y: 1.42, sx: 0.72, sy: 0.78, sz: 1.55 }, 12, 10),                        // barrel
    P.sphere(0.44, coat, { y: 1.48, z: -0.78, sx: 0.78, sy: 0.9, sz: 0.9 }, 11, 9),                 // chest
    P.sphere(0.46, coat, { y: 1.5, z: 0.8, sx: 0.8, sy: 0.92, sz: 0.9 }, 11, 9),                    // rump
    P.box(0.78, 0.16, 0.95, kit.coat, { y: 1.78, z: 0.05, jitter: 0.06 }),                          // saddle blanket
    P.box(0.56, 0.14, 0.62, LEATHER, { y: 1.9, z: 0.05 }),                                          // saddle
    P.box(0.5, 0.2, 0.12, shade(LEATHER, 1.2), { y: 1.98, z: -0.28, rx: -0.4 }),                    // pommel
  ], MAT.vc, 21);
  g.add(body);

  const neck = new THREE.Group();
  neck.position.set(0, 1.62, -0.95);
  const neckMesh = meshOf([
    P.taper(0.34, 0.52, 0.95, coat, { y: 0.38, sz: 0.72 }),
    P.box(0.1, 0.95, 0.34, dark, { y: 0.42, z: 0.3, rx: 0.15, jitter: 0.2 }),                       // mane
  ]);
  neck.add(neckMesh);
  const headG = new THREE.Group();
  headG.position.set(0, 0.86, -0.12);
  const headMesh = meshOf([
    P.taper(0.26, 0.4, 0.72, coat, { y: -0.08, z: -0.26, rx: -2.05, sz: 0.78 }),                      // head angled down-forward
    P.box(0.24, 0.22, 0.3, shade(coat, 0.8), { y: -0.34, z: -0.52 }),                               // muzzle
    P.cone(0.07, 0.24, coat, { x: -0.13, y: 0.22, z: 0.02, rz: 0.2 }, 7),                           // ears
    P.cone(0.07, 0.24, coat, { x: 0.13, y: 0.22, z: 0.02, rz: -0.2 }, 7),
    P.box(0.05, 0.05, 0.05, 0x1c1410, { x: -0.17, y: 0.02, z: -0.3 }),                              // eyes
    P.box(0.05, 0.05, 0.05, 0x1c1410, { x: 0.17, y: 0.02, z: -0.3 }),
    P.torus(0.2, 0.03, LEATHER, { y: -0.3, z: -0.48, rx: 0.5 }),                                    // noseband
  ]);
  headG.add(headMesh);
  neck.add(headG);
  neck.rotation.x = -0.55;
  g.add(neck);

  const tail = meshOf([
    P.cone(0.16, 0.95, dark, { y: -0.42, jitter: 0.25 }, 8),
  ]);
  tail.position.set(0, 1.72, 1.18);
  tail.rotation.x = Math.PI + 0.35;
  g.add(tail);

  const legs: { hip: THREE.Group; knee: THREE.Group; front: boolean }[] = [];
  for (const [sx, sz, front] of [[-1, -0.72, true], [1, -0.72, true], [-1, 0.78, false], [1, 0.78, false]] as const) {
    const hip = new THREE.Group();
    hip.position.set(sx * 0.26, 1.28, sz);
    const upper = meshOf([
      P.cyl(front ? 0.13 : 0.17, 0.09, 0.66, coat, { y: -0.3 }, 8),
      P.sphere(front ? 0.15 : 0.2, coat, { y: -0.05, sz: 1.2 }, 9, 7),
    ]);
    hip.add(upper);
    const knee = new THREE.Group();
    knee.position.y = -0.62;
    const lower = meshOf([
      P.cyl(0.075, 0.06, 0.58, shade(coat, 0.9), { y: -0.27 }, 8),
      P.box(0.15, 0.1, 0.2, 0x2c2620, { y: -0.6, z: -0.03 }),                                        // hoof
    ]);
    knee.add(lower);
    hip.add(knee);
    g.add(hip);
    legs.push({ hip, knee, front });
  }

  let rider: SoldierRig | null = null;
  if (opts.rider !== false) {
    rider = buildSoldier(kit, { pose: opts.riderPose ?? 'seated', seed: (opts.seed ?? 5) + 100 });
    rider.group.position.set(0, 1.08, 0.05);
    g.add(rider.group);
  }

  return {
    group: g,
    setGait(gait, t = 0) {
      if (gait === 'stand') {
        legs.forEach((l, i) => { l.hip.rotation.x = i === 1 ? 0.06 : 0; l.knee.rotation.x = 0; });
        neck.rotation.x = -0.55; g.position.y = 0; g.rotation.x = 0;
        if (rider) { rider.group.rotation.x = 0; rider.group.position.y = 1.08; }
      } else {
        // Gallop phase (round 2 fix): horse faces -Z, travels -Z. Same rule
        // as the march - during stance the hoof moves backward (+Z) relative
        // to the body, so hip angle decreases through zero. Sequence reads
        // hind pair -> front pair -> suspension: hind phase leads by ~2.2 rad.
        // Front knee (carpus) flexes shin-back (negative), hind hock flexes
        // cannon-forward (positive), both during the forward swing.
        // Stride ~3.2 units/cycle at w=9 -> translate ~4.6 units/s to match.
        const ph = t * 9;
        legs.forEach((l, i) => {
          const p = ph - (l.front ? 0 : 2.2) + (i % 2) * 0.35;                                       // slight lead-leg offset
          l.hip.rotation.x = -Math.sin(p) * 0.72;
          const swing = Math.max(0, -Math.cos(p));
          l.knee.rotation.x = l.front ? -swing * 0.95 : swing * 0.8 - 0.12;
        });
        neck.rotation.x = -0.64 + Math.sin(ph + 0.4) * 0.13;                                         // reach forward in suspension, gather at landing
        g.position.y = 0.05 + (Math.sin(ph + 0.9) * 0.5 + 0.5) * 0.13;                               // suspension peak after front push-off
        g.rotation.x = Math.sin(ph - 0.8) * 0.05;                                                    // rock: nose down at front landing, up at hind drive
        tail.rotation.x = Math.PI + 0.75;
        if (rider) {
          rider.group.rotation.x = -0.14 + Math.sin(ph - 0.5) * 0.04;                                // lean into the motion
          rider.group.position.y = 1.08 + Math.sin(ph + 0.6) * 0.035;
        }
      }
    },
  };
}

// ---------------------------------------------------------------- instancing
/** Flatten a rig group into one vertex-colored geometry (for InstancedMesh). */
export function flattenGroup(root: THREE.Group): THREE.BufferGeometry {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const pos: number[] = [], nor: number[] = [], col: number[] = [];
  const nm = new THREE.Matrix3();
  const v = new THREE.Vector3(), n = new THREE.Vector3();
  root.traverse(o => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const geo = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry;
    const m = new THREE.Matrix4().multiplyMatrices(inv, mesh.matrixWorld);
    nm.getNormalMatrix(m);
    const pa = geo.getAttribute('position'), na = geo.getAttribute('normal'), ca = geo.getAttribute('color');
    const matCol = (mesh.material as THREE.MeshStandardMaterial).color;
    for (let i = 0; i < pa.count; i++) {
      v.fromBufferAttribute(pa, i).applyMatrix4(m);
      n.fromBufferAttribute(na, i).applyMatrix3(nm).normalize();
      pos.push(v.x, v.y, v.z); nor.push(n.x, n.y, n.z);
      if (ca) col.push(ca.getX(i), ca.getY(i), ca.getZ(i));
      else col.push(matCol.r, matCol.g, matCol.b);
    }
  });
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  out.computeBoundingSphere();
  return out;
}

const _geoCache = new Map<string, THREE.BufferGeometry>();
// Dominant cycle frequency (rad/s) of each time-parameterised pose, matching
// the sin(t*w) inside setPose / setGait. `phase` below is a true cycle
// fraction for every animated pose (previously only march was exact: rout,
// melee and thrust were scaled by march's 7.5, reload ignored phase, and the
// gallop took phase as raw seconds), so phase-group offsets of 1/4 land a
// quarter cycle apart in stride, chop, thrust and ramrod alike.
const POSE_FREQ: Partial<Record<Pose, number>> = {
  march: 7.5, rout: 11, melee: 7, thrust: 6, reload: 5, idle: 1.7,
};
const GALLOP_FREQ = 9;
/** Whole-soldier merged geometry for a kit+pose at a cycle-fraction phase.
 *  Static poses (stand/aim/fire/point/fall/charge-on-foot/seated) ignore
 *  phase and share one cached geometry across phase groups. */
export function soldierGeometry(kit: Kit, pose: Pose = 'stand', phase = 0): THREE.BufferGeometry {
  const gallop = kit.mounted && (pose === 'charge' || pose === 'march');
  const freq = POSE_FREQ[pose];
  const effPhase = gallop || freq ? ((phase % 1) + 1) % 1 : 0;
  const key = `${kit.id}:${pose}:${effPhase}`;
  let geo = _geoCache.get(key);
  if (!geo) {
    if (kit.mounted) {
      const h = buildHorse(kit, { seed: 3 });
      h.setGait(gallop ? 'gallop' : 'stand', effPhase * (Math.PI * 2 / GALLOP_FREQ));
      geo = flattenGroup(h.group);
    } else {
      const s = buildSoldier(kit, { pose, seed: 3 });
      if (freq) s.setPose(pose, effPhase * (Math.PI * 2 / freq));
      geo = flattenGroup(s.group);
    }
    _geoCache.set(key, geo);
  }
  return geo;
}

export function kitTriCounts(): Record<string, number> {
  const out: Record<string, number> = {};
  for (const k of KITS) out[k.id] = triCount(soldierGeometry(k, k.mounted ? 'charge' : 'aim'));
  return out;
}
