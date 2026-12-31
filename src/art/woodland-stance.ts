// How the Native nations' fighters carry themselves: not on parade. At ease
// they cradle the gun; near the enemy or in cover they crouch, take a knee
// and run bent low. Pictures only: no effect on hits, speed or cover.
import * as THREE from 'three';

export type Stance = 'ease' | 'crouch' | 'kneel' | 'run';

/** Stance for one of a unit's four phase groups; undefined = the usual pose.
 *  Neighbours are in different groups, so a unit is always a mix. */
export function stanceFor(pose: string, group: number, low: boolean): Stance | undefined {
  if (pose === 'stand') return low ? (group % 2 ? 'kneel' : 'crouch') : group === 3 ? undefined : 'ease';
  if (pose === 'march') return low ? 'run' : undefined;
  return undefined;
}
/** Who drops to a knee to load and fire: every second man, three in four in cover. */
export const kneelsToFire = (group: number, cover: boolean): boolean => cover ? group !== 0 : group % 2 === 1;

/** Near an enemy that can be seen, with a margin so men do not bob up and down. */
export const LOW_M = 140;
export const staysLow = (was: boolean, cover: boolean, enemyM: number): boolean =>
  cover || enemyM < (was ? LOW_M * 1.2 : LOW_M);

/** Bend a rig that already has its pose. Called once per cached geometry. */
export function applyStance(rig: THREE.Group, stance: Stance): void {
  const part = (n: string) => rig.getObjectByName(n)!;
  const torso = part('socket:torso'), head = part('socket:head'), gun = part('weapon');
  const armL = part('armL.shoulder'), armR = part('armR.shoulder');
  const elbowL = part('armL.elbow'), elbowR = part('armR.elbow');
  const legs = [[part('legL.hip'), part('legL.knee')], [part('legR.hip'), part('legR.knee')]];
  const hipY = .84;
  /** Lower the body and lean it forward from the hips. */
  const body = (drop: number, lean: number) => {
    for (const o of [torso, head, armL, armR]) {
      const up = o.position.y - hipY;
      o.position.y = hipY + up * Math.cos(lean) - drop; o.position.z -= up * Math.sin(lean);
    }
    torso.rotation.x = -lean;
    for (const [hip] of legs) hip.position.y -= drop;
  };
  /** Gun across the body, muzzle up to the left, left hand under the barrel. */
  const cradle = (raise: number) => {
    armR.rotation.set(.15 + raise, 0, -.12); elbowR.rotation.x = 1.15;
    armL.rotation.set(.6 + raise, 0, .42); elbowL.rotation.x = 1.25;
    // Undo the arm's own turn first, then lay the gun across the chest.
    const arm = new THREE.Quaternion().setFromEuler(armR.rotation)
      .multiply(new THREE.Quaternion().setFromEuler(elbowR.rotation)).invert();
    gun.quaternion.copy(arm).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-.12, 0, .8)));
    gun.position.set(0, 0, 0);
  };
  if (stance === 'ease') { cradle(0); return; }
  if (stance === 'kneel') {
    body(.37, .12); cradle(.1);
    legs[0][0].rotation.x = 1.35; legs[0][1].rotation.x = -1.35;   // foot planted forward
    legs[1][0].rotation.x = -.3; legs[1][1].rotation.x = -1.3;     // knee down, shin back
    return;
  }
  if (stance === 'crouch') {
    body(.07, .42); cradle(.25); head.rotation.x = .1;
    legs[0][0].rotation.x = .85; legs[0][1].rotation.x = -1.05;
    legs[1][0].rotation.x = .3; legs[1][1].rotation.x = -.95;
    return;
  }
  // run: bent forward, knees soft, gun trailed low in the right hand
  body(.09, .45); head.rotation.x = .15;
  for (const [hip, knee] of legs) { hip.rotation.x += .32; knee.rotation.x -= .5; }
  armR.rotation.set(.1 + armL.rotation.x * -.3, 0, -.16); elbowR.rotation.x = .35;
  armL.rotation.x += .35; elbowL.rotation.x = .8;
  gun.rotation.set(-1.35 - armR.rotation.x - elbowR.rotation.x, 0, 0); gun.position.set(0, 0, 0);
}
