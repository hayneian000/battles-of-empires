// Visibility hysteresis (Plevna flicker, Ian video Dec 23 2026):
// redoubt garrisons toggled at sub-second scale because spotting was
// a binary function of the tick - LOS over the crest flipping as
// attackers moved, and rifle reload 7.5s outlasting the old flat 6s
// firing reveal. Pure tracker in src/visibility.ts; evidence wiring
// in units.ts asserted as static contract (units.ts cannot be
// imported by node). Live seeded counts: QA measure script, numbers
// in docs/changelog/visibility-hysteresis.md.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  PARAPET, VIS, firingRevealS, firingStepUp, ghostAlpha, newVisState,
  rangeThreshold, updateVisibility,
} from '../src/visibility.ts';

const units = readFileSync(new URL('../src/units.ts', import.meta.url), 'utf8');
const render = readFileSync(new URL('../src/render.ts', import.meta.url), 'utf8');
const hud = readFileSync(new URL('../src/hud.ts', import.meta.url), 'utf8');
const combat = readFileSync(new URL('../src/combat.ts', import.meta.url), 'utf8');

// Feed evidence at 4Hz (the unitVisible cache cadence) for `seconds`;
// fn(t) -> evidence. Returns sampled phases.
function feed(st, seconds, fn, pos = () => [10, 20]) {
  const phases = [];
  for (let t = 0; t <= seconds; t += 0.25) {
    const [x, z] = pos(t);
    phases.push(updateVisibility(st, t, fn(t), x, z));
  }
  return phases;
}
const transitionsOf = phases =>
  phases.filter((p, i) => i > 0 && p !== phases[i - 1]).length;

test('threshold oscillation cannot toggle: weak/none alternating at 4Hz', () => {
  // Raw binary spotting (old behaviour) toggles every sample.
  const raw = [];
  for (let t = 0; t <= 120; t += 0.25) raw.push(Math.floor(t / 0.25) % 2 === 0);
  assert.ok(transitionsOf(raw) > 400, 'old binary model flickers');
  // Tracker: weak never holds for the confirm dwell, so a unit that
  // was never honestly spotted stays hidden - zero transitions.
  const st = newVisState();
  const phases = feed(st, 120, t => (Math.floor(t / 0.25) % 2 === 0 ? 'weak' : 'none'));
  assert.equal(transitionsOf(phases), 0);
  assert.equal(st.phase, 'hidden');
  // And a spotted unit on the same threshold stays visible: none
  // never holds for the exit-confirm dwell.
  const st2 = newVisState();
  updateVisibility(st2, 0, 'strong', 0, 0);
  const phases2 = feed(st2, 120, t => (Math.floor(t / 0.25) % 2 === 0 ? 'none' : 'weak'));
  assert.equal(transitionsOf(phases2), 0);
  assert.equal(st2.phase, 'visible');
});

test('enter/exit range thresholds form a no-oscillation band', () => {
  const range = 100; // e.g. wood-edge spotting range
  assert.equal(rangeThreshold(range, false), range * VIS.enterMult);
  assert.equal(rangeThreshold(range, true), range * VIS.exitMult);
  assert.ok(rangeThreshold(range, false) < rangeThreshold(range, true));
  // A unit hovering at 95-110m: never spotted from hidden (enter 88),
  // never lost once visible (exit 115).
  for (const d of [90, 95, 100, 110, 114]) {
    assert.ok(d >= rangeThreshold(range, false), `${d}m does not spot`);
    assert.ok(d < rangeThreshold(range, true), `${d}m does not lose`);
  }
});

test('weak evidence spots after confirm dwell, not instantly', () => {
  const st = newVisState();
  assert.equal(updateVisibility(st, 0, 'weak', 5, 5), 'hidden');
  assert.equal(updateVisibility(st, VIS.confirmS - 0.01, 'weak', 5, 5), 'hidden');
  assert.equal(updateVisibility(st, VIS.confirmS, 'weak', 5, 5), 'visible');
});

test('minimum visible dwell + exit confirm, then fading frozen ghost', () => {
  const st = newVisState();
  updateVisibility(st, 0, 'strong', 30, 40);
  // Evidence stops at t=0.5 (unit ducks behind the crest and moves).
  // Still visible through min-visible dwell even though exit-confirm
  // alone would have expired at 0.5+1.4=1.9.
  for (const t of [0.5, 1.9, VIS.minVisibleS - 0.01]) {
    assert.equal(updateVisibility(st, t, 'none', 99, 99), 'visible', `t=${t}`);
  }
  assert.equal(updateVisibility(st, VIS.minVisibleS, 'none', 99, 99), 'ghost');
  // Ghost is frozen at last-known (30,40), never tracks the unseen
  // unit to (99,99): no x-ray through dead ground/woods.
  assert.equal(st.lastX, 30); assert.equal(st.lastZ, 40);
  const a0 = ghostAlpha(st, VIS.minVisibleS);
  const a1 = ghostAlpha(st, VIS.minVisibleS + VIS.ghostS / 2);
  assert.ok(a0 > a1 && a1 > 0, `ghost fades ${a0} -> ${a1}`);
  // Expiry: ghost -> hidden after ghostS, alpha null.
  assert.equal(ghostAlpha(st, VIS.minVisibleS + VIS.ghostS), null);
  assert.equal(st.phase, 'hidden');
});

test('minimum hidden dwell blocks weak re-spot; strong overrides', () => {
  const st = newVisState();
  updateVisibility(st, 0, 'strong', 0, 0);
  feed(st, VIS.minVisibleS, () => 'none'); // -> ghost at minVisibleS
  assert.equal(st.phase, 'ghost');
  const fadeAt = VIS.minVisibleS + VIS.ghostS;
  updateVisibility(st, fadeAt, 'none', 0, 0);
  assert.equal(st.phase, 'hidden');
  // Weak evidence inside min-hidden dwell does not even accumulate.
  updateVisibility(st, fadeAt + 0.5, 'weak', 0, 0);
  assert.equal(updateVisibility(st, fadeAt + VIS.minHiddenS + VIS.confirmS - 0.01, 'weak', 0, 0), 'hidden');
  // Strong (firing/melee/close) spots immediately from any phase.
  const st2 = newVisState();
  updateVisibility(st2, 100, 'strong', 1, 2);
  assert.equal(st2.phase, 'visible');
});

test('firing reveal exceeds reload (no between-volley flicker) and expires', () => {
  // rifle1877 reload 7.5s vs old flat 6s reveal was the Plevna bug.
  assert.ok(firingRevealS(7.5) > 7.5, `rifle reveal ${firingRevealS(7.5)}`);
  assert.ok(firingRevealS(20) > 20, '1877 guns stay revealed in continuous fire');
  assert.ok(firingRevealS(26) > 26, 'musket volleys stay revealed');
  assert.ok(firingRevealS(46) <= 30, 'bounded: silent bombard is lost again');
  assert.equal(firingRevealS(undefined), 6);
  // Continuous rifle fire every 7.5s for 180s: strong evidence never
  // lapses, zero transitions after first spot. Old 6s reveal left a
  // 1.5s hidden gap per volley (~48 transitions).
  const reveal = firingRevealS(7.5);
  const st = newVisState();
  const phases = feed(st, 180, t => (t % 7.5 <= reveal ? 'strong' : 'none'));
  assert.equal(transitionsOf(phases), 0);
  const old = []; // old code: visible iff within flat 6s of last shot
  for (let t = 0; t <= 180; t += 0.25) old.push(t % 7.5 <= 6);
  console.log(`[visibility] rifle-fire transitions old=${transitionsOf(old)} new=${transitionsOf(phases)}`);
  assert.ok(transitionsOf(old) >= 20, 'old reveal flickered between volleys');
  // Cease fire: reveal expires, unit ghosts then hides (bounded).
  const st3 = newVisState();
  updateVisibility(st3, 0, 'strong', 0, 0); // last shot
  const after = feed(st3, reveal + VIS.exitConfirmS + VIS.ghostS + 1,
    t => (t <= reveal ? 'strong' : 'none'));
  assert.equal(after.at(-1), 'hidden');
});

test('seeded Plevna-like garrison: transitions bounded vs raw binary', () => {
  // Deterministic pseudo-random LOS (mulberry32, seed 1877) flipping
  // with p=0.35 per 0.25s sample as attackers cross dead ground, plus
  // rifle volleys every 7.5s. Raw = LOS or 6s reveal (old code);
  // tracker = weak LOS / strong firing-reveal evidence.
  let a = 1877 >>> 0;
  const rng = () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const st = newVisState();
  let los = false, rawPrev = null, rawTrans = 0;
  const phases = [];
  for (let t = 0; t <= 180; t += 0.25) {
    if (rng() < 0.35) los = !los;
    const sinceShot = t % 7.5;
    const raw = los || sinceShot <= 6;
    if (rawPrev !== null && raw !== rawPrev) rawTrans++;
    rawPrev = raw;
    const ev = sinceShot <= firingRevealS(7.5) ? 'strong' : los ? 'weak' : 'none';
    phases.push(updateVisibility(st, t, ev, -40, 88));
  }
  const trans = transitionsOf(phases);
  console.log(`[visibility] seeded garrison 180s transitions raw=${rawTrans} tracker=${trans}`);
  assert.ok(rawTrans > 40, `raw model flickers (${rawTrans})`);
  assert.ok(trans <= 4, `tracker bounded (${trans})`);
});

test('units.ts wiring: observer all-visible, close/melee strong, ghost frozen', () => {
  assert.match(units, /u\.side === G\.playerSide \|\| G\.aiVsAi/);
  assert.match(units, /updateVisibility\(visState\(u\), now, 'strong'/,
    'observer/own side keeps tracker warm (no blink on take-control)');
  assert.match(units, /u\.engaged \|\| u\.state === 'routing'/);
  assert.match(units, /firingRevealFor\(u\)/);
  assert.match(units, /VIS\.closeExitM : VIS\.closeEnterM/);
  assert.match(units, /rangeThreshold\(spottingRangeFor\(u\), wasVisible\)/);
  assert.match(units, /rangeThreshold\(visibilityRange\(\), wasVisible\)/);
  assert.match(units, /wasVisible \? 300 : 340/, 'dead-ground gate hysteresis');
  assert.match(units, /u\.hidden && !u\.revealed\) \{ visStates\.delete\(u\); return false; \}/,
    'scripted ambush never leaves a ghost');
  assert.match(units, /x: st\.lastX, z: st\.lastZ/, 'ghost at frozen last-known');
  // Ghost marker rendered (ring) + minimap, men/banner still gated on
  // unitVisible so a ghost is never pickable/x-ray.
  assert.match(render, /updateGhostMarker\(u\)/);
  assert.match(render, /unitGhost\(u\)/);
  assert.match(hud, /unitGhost\(u\)/);
});

test('parapet: on firing step only when about to fire / just fired', () => {
  const base = { inWorks: true, missile: true, mounted: false,
    artillery: false, speed: 0, reload: 7.5, sinceFired: 99,
    engaged: false, fireAtWill: true, ammo: 10 };
  assert.equal(firingStepUp(base), false, 'reloading behind parapet');
  assert.equal(firingStepUp({ ...base, reload: PARAPET.stepUpLeadS }), true,
    'steps up before the volley');
  assert.equal(firingStepUp({ ...base, reload: 0 }), true, 'loaded, manning parapet');
  assert.equal(firingStepUp({ ...base, sinceFired: PARAPET.duckAfterS }), true,
    'still up just after firing');
  assert.equal(firingStepUp({ ...base, sinceFired: PARAPET.duckAfterS + 0.01 }), false,
    'ducks to reload');
  assert.equal(firingStepUp({ ...base, reload: 0, speed: 2 }), false,
    'moving through the work is not on the step');
  assert.equal(firingStepUp({ ...base, reload: 0, fireAtWill: false }), false,
    'hold-fire stays hidden');
  assert.equal(firingStepUp({ ...base, reload: 0, ammo: 0 }), false);
  assert.equal(firingStepUp({ ...base, reload: 0, inWorks: false }), false);
  assert.equal(firingStepUp({ ...base, reload: 0, mounted: true }), false);
  assert.equal(firingStepUp({ ...base, reload: 0, artillery: true }), false);
  assert.equal(firingStepUp({ ...base, engaged: true }), true,
    'melee at the parapet is exposed');
  // Step-up lead must exceed the spotting confirm dwell, or the
  // defender could fire before the enemy can spot him.
  assert.ok(PARAPET.stepUpLeadS > VIS.confirmS);
});

test('parapet cycle: spotted before volley, ghost while ducked, bounded', () => {
  // Musket garrison, 26s reload, LOS only over the crest (weak when
  // on the step, none ducked), firing strong only on the step.
  const st = newVisState();
  const phases = [];
  let firedWhileHidden = 0, volleys = 0;
  for (let t = 0; t <= 150; t += 0.25) {
    const sinceShot = t % 26, reload = 26 - sinceShot;
    const onStep = firingStepUp({ inWorks: true, missile: true,
      mounted: false, artillery: false, speed: 0, reload,
      sinceFired: sinceShot, engaged: false, fireAtWill: true, ammo: 10 });
    const ev = sinceShot === 0 && t > 0 ? 'strong' : onStep ? 'weak' : 'none';
    const phase = updateVisibility(st, t, ev, -40, 88);
    phases.push(phase);
    if (sinceShot === 0 && t > 0) {
      volleys++;
      // At the volley instant the defender must already be visible
      // (spotted during step-up), never shoot-through-invisible.
      if (phases.at(-2) !== 'visible') firedWhileHidden++;
    }
  }
  const trans = transitionsOf(phases);
  console.log(`[visibility] parapet cycle 150s volleys=${volleys} transitions=${trans} firedWhileHidden=${firedWhileHidden}`);
  assert.equal(firedWhileHidden, 0);
  // Intentional rhythm: visible (step+fire) -> ghost -> hidden ->
  // visible (next step-up). Bounded at 3 per volley, ghost bridges
  // the first part of the ducked window.
  assert.ok(trans <= volleys * 3 + 3, `bounded rhythm (${trans})`);
  assert.ok(phases.includes('ghost'), 'ducked window reads as last-known ghost');
  // Rifle garrison (7.5s cycle) in continuous fire never ducks:
  // step-up lead + duck-after cover the cycle, zero transitions -
  // the Plevna show/disappear rhythm does not come back.
  const rifle = newVisState();
  const rPhases = [];
  for (let t = 0; t <= 150; t += 0.25) {
    const sinceShot = t % 7.5, reload = 7.5 - sinceShot;
    const onStep = firingStepUp({ inWorks: true, missile: true,
      mounted: false, artillery: false, speed: 0, reload,
      sinceFired: sinceShot, engaged: false, fireAtWill: true, ammo: 10 });
    assert.ok(onStep, `rifle garrison on step at t=${t}`);
    rPhases.push(updateVisibility(rifle, t,
      sinceShot === 0 && t > 0 ? 'strong' : 'weak', -40, 88));
  }
  assert.ok(transitionsOf(rPhases) <= 1, 'only the initial spot');
});

test('parapet wiring: shared sight heights, no flat fire in or out ducked', () => {
  assert.match(units, /export function sightHeightFor/);
  assert.match(units, /base \+ PARAPET\.stepHeightM/);
  assert.match(units, /PARAPET\.duckedHeightM/);
  assert.match(units, /sightHeightFor\(f, h\), sightHeightFor\(u, h\)/,
    'spotting LOS uses parapet sight heights');
  assert.match(units, /!ducked && now - u\.lastFiredAt <= firingRevealFor\(u\)/,
    'firing reveal does not render through parapet while ducked');
  assert.match(combat, /eyeH: shooterUnit \? sightHeightFor\(shooterUnit, 1\.7\) : 1\.7/);
  assert.match(combat, /targetH: sightHeightFor\(target, 1\.7\)/,
    'shooting exposure uses the same sight heights as spotting');
  assert.match(combat, /duckedBehindParapet\(target\)/);
  assert.match(combat, /canTargetFlat: false, deadGround: true/,
    'flat fire cannot shoot ducked defenders through the work');
  assert.match(combat, /inParapetWorks\(u\) && !onFiringStep\(u\)\) return;/,
    'ducked defenders hold fire: no shoot-through-invisible');
  // Moving through a work is exposed, not ducked: no invisible +
  // flat-fire-immune troops mid-stride crossing a trench/redoubt.
  assert.match(units, /u\.state !== 'routing' && u\.speedNow < 0\.8\s+&& inParapetWorks\(u\) && !onFiringStep\(u\)/,
    'ducked requires stationary');
  // Ghost rings die with the battle worldGroup, never leak via scene.
  assert.match(render, /\(G\.worldGroup \?\? scene\)\.add\(ring\)/);
  assert.match(render, /ghostWorld !== G\.worldGroup/);
});
