// battle-sound.ts - what makes a noise, and when. Reads the battle once a
// frame and plays it through G.audio. Never writes to the battle and never
// draws from G.rng, so results are the same with the sound on, off or absent.
import { G, type PhysBody, type Unit } from './core';
import { WEAPONS } from './data/weapons/index';
import { camera } from './scene';
import { groundH } from './terrain';
import { aliveMen, unitVisible } from './units';

/** The ear hangs between the spot you look at and the camera. At the
 *  camera itself a battle below sounds further off than it looks. */
const EAR = .6;
/** Small sounds (feet, hooves, ramrods) are not worth starting beyond this. */
const NEAR = 170;

const due = new WeakMap<Unit, { step: number; melee: number; reload: number }>();
/** Round shot that has already landed, by the life it had left (bodies are reused). */
const landed = new WeakMap<PhysBody, number>();

/** Seconds between footfalls: quicker at a run. */
export const stepGap = (speed: number, mounted: boolean): number =>
  mounted ? (speed > 3 ? .44 : .72) : Math.max(.34, Math.min(.62, .62 - (speed - 1.6) * .16));

export function updateBattleSound(): void {
  const live = G.phase === 'battle' || G.phase === 'deployment' || G.phase === 'results';
  if (!live || G.simming) { G.audio.setAir(0); return; }
  const ear = G.audio.ear, c = camera.position;
  ear.x = G.cam.x + (c.x - G.cam.x) * EAR; ear.z = G.cam.z + (c.z - G.cam.z) * EAR;
  ear.y = Math.max(8, (c.y - groundH(G.cam.x, G.cam.z)) * EAR); ear.yaw = G.cam.yaw;
  G.audio.setAir(.05 + Math.min(1, ear.y / 260) * .13);
  if (G.phase !== 'battle' || G.paused || G.audio.muted) return;

  const now = G.battleTime;
  for (const u of G.units) {
    if (u.state === 'destroyed' || u.state === 'escaped' || !u.awake) continue;
    if (Math.hypot(u.x - ear.x, u.z - ear.z, ear.y) > NEAR) continue;
    let d = due.get(u);
    // a new battle starts the clock again, so an old time can lie far ahead
    if (!d || d.step > now + 5) due.set(u, d = { step: now + Math.random() * .6, melee: now, reload: now + Math.random() * 2 });
    const moving = u.speedNow > .5 && now >= d.step, fighting = u.engaged && now >= d.melee;
    const w = u.def.missile ? WEAPONS[u.def.missile] : null;
    const loading = !!w && w.smoke > 0 && u.reload > 1 && !u.engaged && u.speedNow < .5 && now >= d.reload;
    if (!moving && !fighting && !loading) continue;
    // never give away men the player cannot see
    if (!unitVisible(u)) continue;
    const size = Math.min(1.3, Math.sqrt(aliveMen(u) / 40));
    if (moving) {
      const mounted = !!u.def.mounted && !u.dismounted;
      d.step = now + stepGap(u.speedNow, mounted);
      G.audio.at(mounted ? 'gallop' : 'step', u.x, u.z, size * (mounted && u.speedNow <= 3 ? .5 : 1));
    }
    if (fighting) { d.melee = now + .36 + Math.random() * .2; G.audio.at('melee', u.x, u.z, size); }
    if (loading) { d.reload = now + 1.9 + Math.random() * 1.4; G.audio.at('reload', u.x, u.z, size); }
  }
  for (const pb of G.physBodies) {
    if (pb.kind !== 'ball' || (landed.get(pb) ?? -1) >= pb.life) continue;
    const p = pb.mesh.position;
    if (p.y - groundH(p.x, p.z) < pb.radius + .5) { landed.set(pb, pb.life); G.audio.at('impact', p.x, p.z); }
  }
}
