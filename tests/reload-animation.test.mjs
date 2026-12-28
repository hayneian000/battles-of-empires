// Reload animation (Lane H): the drill cycle is tied to the unit's actual
// reload timer, per era variant, desynced per man, with front-rank kneel
// for 1700s line infantry. Pure tables/pose sampling imported for real;
// poseFor is the real extracted units.ts code via move-anim-harness.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { closeApp, openApp } from './app-harness.mjs';
import {
  RELOAD_PHASES, RAM_STROKES, reloadVariantFor, reloadProgress,
  groupOffset, manProgress, phaseAt, kneelsFrontRank,
} from '../src/art/reload.ts';
import { sampleReloadPose, presentPose, propsFor } from '../src/art/reload-pose.ts';
import { WEAPONS, ARTILLERY } from '../src/data/weapons/index.ts';
import * as H from './move-anim-harness.mjs';

let app;
before(async () => { app = await openApp(); });
after(closeApp);
/** Freeze one musket line mid-drill and read what is drawn. */
const drill = (reload, battleTime, formation = 'line') => app.eval((r, t, f) => { const { G, combat, THREE } = window.T;
  const u = G.units.find(x => x.side === 'a' && x.defKey === 'lineInfRed');
  G.units.forEach(x => { if (x !== u) { x.x = -230; x.men.forEach(m => { m.x = -230; }); } }); u.x = 0; G.cam.x = 0; G.cam.z = u.z; G.cam.dist = 60;
  if (u.formation !== f) { u.formation = f; u.slotsCache = null; const s = window.T.units.formationSlots(u);
    u.men.forEach((m, i) => { m.slotX = s[i].x; m.slotZ = s[i].z; }); }
  Object.assign(u, { reload: r, reloadTotal: 26, volleyAt: t - 9, engaged: false, speedNow: 0 }); G.battleTime = t;
  window.T.frame();
  const um = G.unitMeshes.get(u.id), kneel = [];
  um.aliveIms[0].parent.children.forEach(o => { if (o instanceof THREE.InstancedMesh && o.visible
    && o.material === um.aliveIms[0].material && !um.aliveIms.includes(o) && o !== um.deadIm) kneel.push(...window.T.drawn(o)); });
  const here = kneel.filter(p => p.x > -200); // the material is shared with other units, parked at -230
  return { pose: um.aliveIms.map(i => i.geometry.uuid).join(), standing: um.aliveIms.flatMap(window.T.drawn).length,
    kneeling: here.length, front: u.men.filter(m => m.slotZ < .6).length, men: u.men.length }; }, reload, battleTime, formation);

const src = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');

test('variant mapping covers every missile/artillery key in the data', () => {
  for (const key of Object.keys(WEAPONS))
    assert.notEqual(reloadVariantFor(key), 'none', `${key} has no reload variant`);
  for (const key of Object.keys(ARTILLERY))
    assert.equal(reloadVariantFor(undefined, key), 'artillery');
  assert.equal(reloadVariantFor('musket'), 'musket');
  assert.equal(reloadVariantFor('rifle1877'), 'rifle1877');
  assert.equal(reloadVariantFor('arquebus'), 'arquebus');
  assert.equal(reloadVariantFor('handgun'), 'handgun');
  assert.equal(reloadVariantFor('arbalest'), 'crossbow');
  assert.equal(reloadVariantFor('longbow'), 'longbow');
  assert.equal(reloadVariantFor(undefined), 'none');
});

test('phase tables are contiguous, cover [0,1], and name the drill', () => {
  const required = {
    musket: ['recoil', 'lower', 'cartridge', 'ramrod-draw', 'ram', 'ramrod-return', 'prime', 'shoulder', 'present'],
    arquebus: ['recoil', 'lower', 'powder', 'ramrod-draw', 'ram', 'ramrod-return', 'prime', 'present'],
    handgun: ['recoil', 'lower', 'powder', 'ramrod-draw', 'ram', 'ramrod-return', 'prime', 'present'],
    rifle1877: ['recoil', 'lower', 'breech-open', 'cartridge', 'breech-close', 'present'],
    crossbow: ['lower', 'span', 'bolt', 'present'],
    longbow: ['nock', 'raise', 'draw', 'hold'],
    artillery: ['sponge', 'load', 'ram', 'prime', 'lay'],
  };
  for (const [variant, table] of Object.entries(RELOAD_PHASES)) {
    assert.equal(table[0].from, 0, `${variant} starts at 0`);
    assert.equal(table[table.length - 1].to, 1, `${variant} ends at 1`);
    for (let i = 1; i < table.length; i++)
      assert.equal(table[i].from, table[i - 1].to, `${variant} gap before ${table[i].name}`);
    for (const name of required[variant] ?? [])
      assert.ok(table.some(p => p.name === name), `${variant} missing phase ${name}`);
  }
  assert.equal(RAM_STROKES.musket, 3);
  assert.equal(RAM_STROKES.handgun, 2);
  // phaseAt agrees with the table at every boundary
  for (const [variant, table] of Object.entries(RELOAD_PHASES))
    for (const ph of table)
      assert.equal(phaseAt(variant, (ph.from + ph.to) / 2).name, ph.name);
});

test('progress is tied to the actual timer, not a free-running loop', async () => {
  // musket: 26 s timer, half spent = half the drill, whatever the clock
  assert.equal(reloadProgress(26, 26), 0);
  assert.equal(reloadProgress(13, 26), .5);
  assert.equal(reloadProgress(0, 26), 1);
  // platoon fire folds into reloadTotal (.34x), so progress still spans it
  assert.equal(reloadProgress(26 * .34 / 2, 26 * .34), .5);
  // before the first shot there is no cycle: loaded
  assert.equal(reloadProgress(4, undefined), 1);
  assert.equal(reloadProgress(4, 0), 1);
  // overrun/underrun clamp
  assert.equal(reloadProgress(-2, 26), 1);
  assert.equal(reloadProgress(30, 26), 0);
  // kept as a source check (sim code): the denominator at both shot sites
  const combat = src('../src/combat.ts');
  assert.equal((combat.match(/u\.reloadTotal = u\.reload/g) ?? []).length, 2,
    'combat sets reloadTotal for volleys and artillery');
  // on the field: the drawn pose follows u.reload, never the clock
  await app.battle('custom');
  const mid = await drill(13, 40);
  assert.equal((await drill(13, 43.7)).pose, mid.pose, 'same timer, later: same pose');
  assert.notEqual((await drill(6, 43.7)).pose, mid.pose, 'timer moved on: next step of the drill');
});

test('desync: neighbours in different phase groups never drill in lockstep', () => {
  for (const variant of ['musket', 'handgun', 'longbow', 'crossbow', 'artillery']) {
    const offs = [0, 1, 2, 3].map(g => groupOffset(g, variant));
    // artillery crews run half offsets (they coordinate around one gun)
    // and split by role, so their floor is lower
    const floor = variant === 'artillery' ? .007 : .015;
    for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) if (a !== b)
      assert.ok(Math.abs(offs[a] - offs[b]) >= floor,
        `${variant} groups ${a}/${b} too close: ${offs[a]} vs ${offs[b]}`);
    // spread is a drill ripple, not a different volley: < 10% of cycle
    assert.ok(Math.max(...offs) - Math.min(...offs) <= .09, `${variant} offset spread`);
    // mid-cycle men are in measurably different poses
    const poses = [0, 1, 2, 3].map(g =>
      sampleReloadPose(variant, manProgress(13, 26, g, variant), g));
    const arms = poses.map(p => p.armR[0].toFixed(3));
    assert.ok(new Set(arms).size >= 3, `${variant} mid-cycle arm poses ${arms}`);
  }
});

test('poseFor: reload runs the whole timer, aim only the last 1.2 s', () => {
  const foot = H.makeUnit('lineInfRed', { seed: 1 });
  const base = { def: foot.def, state: 'steady', engaged: false, speedNow: 0,
    fireAtWill: true, ammo: 10, volleyAt: -99 };
  H.unitsG.battleTime = 100;
  // loaded, before first shot: no reload drill
  assert.equal(H.unitsFns.poseFor({ ...base, reload: 4 }), 'stand');
  assert.equal(H.unitsFns.poseFor({ ...base, reload: .5 }), 'aim');
  // after the shot: fire window, then reload for the full 26 s
  assert.equal(H.unitsFns.poseFor({ ...base, volleyAt: 99.8, reload: 25.8, reloadTotal: 26 }), 'fire');
  assert.equal(H.unitsFns.poseFor({ ...base, volleyAt: 90, reload: 16, reloadTotal: 26 }), 'reload',
    'still reloading 10 s after the volley (was stand under the 6 s window)');
  assert.equal(H.unitsFns.poseFor({ ...base, volleyAt: 75, reload: 1.3, reloadTotal: 26 }), 'reload');
  assert.equal(H.unitsFns.poseFor({ ...base, volleyAt: 74.5, reload: 1.1, reloadTotal: 26 }), 'aim');
  // moving / engaged / routing override the drill
  assert.equal(H.unitsFns.poseFor({ ...base, speedNow: 2, reload: 16, reloadTotal: 26 }), 'march');
  assert.equal(H.unitsFns.poseFor({ ...base, engaged: true, reload: 16, reloadTotal: 26 }), 'melee');
  // artillery crews drill too
  const crew = H.makeUnit('artilleryRed', { seed: 2 });
  assert.equal(H.unitsFns.poseFor({ def: crew.def, state: 'steady', engaged: false,
    speedNow: 0, fireAtWill: true, ammo: 10, volleyAt: 90, reload: 20, reloadTotal: 38 }), 'reload');
});

test('weapon orientation: butt grounded mid-cycle, barrel level at present', () => {
  // musket grip origin: butt -0.45, muzzle +0.85 along weapon +Y
  const buttY = (st, yBot) => st.w[1] + yBot * Math.cos(st.w[3]);
  const muzzleZ = (st, yMuz) => st.w[2] + yMuz * Math.sin(st.w[3]);
  for (const [variant, yBot, yMuz] of [['musket', -.45, .85], ['arquebus', -.48, .95],
                                        ['handgun', -.85, .71]]) {
    const mid = sampleReloadPose(variant, .5);
    assert.ok(Math.abs(buttY(mid, yBot)) < .08,
      `${variant} butt on ground mid-cycle (buttY=${buttY(mid, yBot).toFixed(2)})`);
    assert.ok(Math.abs(mid.w[3]) < .2, `${variant} muzzle up while loading`);
    const end = presentPose(variant);
    assert.ok(Math.abs(end.w[3] + Math.PI / 2) < .1, `${variant} barrel level at present`); // handgun presents with slight elevation
    assert.ok(muzzleZ(end, yMuz) < -.8, `${variant} muzzle forward of the man`);
    assert.ok(buttY(end, yBot) > 1.2, `${variant} butt at the shoulder`);
  }
  // crossbow inverted for spanning: prod down near the ground
  const span = sampleReloadPose('crossbow', .3);
  assert.ok(Math.cos(span.w[3]) < -.9, 'crossbow prod down in the stirrup');
  assert.ok(Math.abs(presentPose('crossbow').w[3] + Math.PI / 2) < .01);
  // longbow: limbs vertical, string toward the archer, draw hand to cheek
  const hold = presentPose('longbow');
  assert.ok(Math.abs(hold.w[4] - Math.PI / 2) < .01 && Math.abs(hold.w[3]) < .1);
  assert.ok(hold.armR[2] > 1.8, 'draw elbow fully bent at hold');
  const nock = sampleReloadPose('longbow', .2);
  assert.ok(nock.armR[2] < hold.armR[2], 'nock precedes draw');
  // rifle never grounds the butt: waist carry through the breech work
  const breech = sampleReloadPose('rifle1877', .5);
  assert.ok(buttY(breech, -.42) > .4, 'rifle stays at the waist');
});

test('ram strokes oscillate inside the ram phase, count by variant', () => {
  for (const variant of ['musket', 'arquebus', 'handgun']) {
    const ph = RELOAD_PHASES[variant].find(p => p.name === 'ram');
    let peaks = 0, prev = -Infinity, rising = false;
    for (let i = 0; i <= 120; i++) {
      const p = ph.from + (ph.to - ph.from) * i / 120;
      const a = sampleReloadPose(variant, p).armR[0];
      if (a > prev) rising = true;
      else if (rising && a < prev - .01) { peaks++; rising = false; }
      prev = a;
    }
    assert.equal(peaks, RAM_STROKES[variant], `${variant} ram strokes`);
  }
});

test('props follow the drill: ramrod, cartridge, bolt, arrow, shot', () => {
  const kinds = (v, p, role) => propsFor(v, p, role).map(x => x.kind);
  assert.deepEqual(kinds('musket', .18), ['cartridge']);
  assert.deepEqual(kinds('musket', .31), ['ramrod']);   // draw
  assert.deepEqual(kinds('musket', .47), ['ramrod']);   // ram
  assert.deepEqual(kinds('musket', .63), ['ramrod']);   // return
  assert.deepEqual(kinds('musket', .73), []);           // prime: hands only
  assert.deepEqual(kinds('arquebus', .2), ['flask']);
  assert.deepEqual(kinds('arquebus', .78), ['match']);
  assert.deepEqual(kinds('crossbow', .6), ['bolt']);
  assert.deepEqual(kinds('longbow', .2), ['arrow']);    // nock
  assert.deepEqual(kinds('longbow', .7), ['arrow']);    // draw
  assert.deepEqual(kinds('rifle1877', .49), ['cartridge']);
  assert.deepEqual(kinds('artillery', .4, 1), ['ball']); // loader carries shot
  assert.deepEqual(kinds('artillery', .4, 0), []);       // sponger has the staff
  // ramrod strokes move vertically in the muzzle
  const ys = [.4, .45, .5, .55].map(p => propsFor('musket', p)[0].pos[1]);
  assert.ok(Math.max(...ys) - Math.min(...ys) > .2, `ramrod travel ${ys}`);
});

test('front-rank kneel only where the formation supports it', async () => {
  assert.ok(kneelsFrontRank('musket', 'line', 0));
  assert.ok(!kneelsFrontRank('musket', 'line', 1.15), 'second rank stands');
  assert.ok(!kneelsFrontRank('musket', 'loose', 0), 'loose order: no kneel drill');
  assert.ok(!kneelsFrontRank('musket', 'square', 0));
  assert.ok(!kneelsFrontRank('arquebus', 'line', 0), 'matchlock era: standing ranks');
  assert.ok(!kneelsFrontRank('rifle1877', 'line', 0));
  await app.battle('custom');
  const line = await drill(13, 40), loose = await drill(13, 41, 'loose');
  assert.ok(line.front > 20 && line.front < line.men);
  assert.deepEqual([line.kneeling, line.standing], [line.front, line.men - line.front], 'front rank kneels, the rest stand');
  assert.deepEqual([loose.kneeling, loose.standing], [0, loose.men], 'nobody kneels in loose order');
  assert.deepEqual(app.errors, []);
});

test('artillery crew roles differ: sponge, load, ram, prime', () => {
  const at = (role, p) => sampleReloadPose('artillery', p, role);
  // sponge phase: role 0 staff in the muzzle, loader carrying, primer clear
  assert.ok(at(0, .16).w[2] < at(3, .16).w[2] - .2, 'sponger reaches forward');
  assert.ok(at(1, .16).armL[2] > .8, 'loader cradles the shot');
  // ram phase: roles 0/2 staff forward, loader stepped back
  assert.ok(at(2, .61).w[2] < -.5 && at(1, .61).w[2] > -.5);
  // prime phase: role 3 arm up with the linstock
  assert.ok(at(3, .79).armR[0] > at(0, .79).armR[0]);
});
