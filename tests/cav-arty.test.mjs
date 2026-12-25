// Cavalry vs artillery (lane J, Ian Dec 24 2026): horse that reaches
// the guns rapidly kills/routs/abandons the crew and silences or
// captures the battery; loaded canister frontally punishes the
// approach; flank/rear is devastating; formed support infantry
// protecting the guns is the counter. Pure model in ballistics.ts,
// glue in combat.ts/ai.ts (source checks at the end).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  artillerySupportStrength, canisterDiscipline, chargeImpact,
  crewAbandonRead, gunCaptureRead, gunCrewMeleeFactor, gunsSilencedRead,
} from '../src/ballistics.ts';

// Hussars (36 men) at charge speed into a 12-pounder battery crew
// (26 men, morale 72, quality 1.05) - the arena cells, pure form.
const crew = (extra = {}) => chargeImpact({
  cavMen: 36, speed: 8.2, defenderMen: 26, square: false, flank: false,
  volleyAtPointBlank: false, defenderQuality: 1.05 * (0.85 + 0.05 * 0.3),
  defenderRanks: 3, burstFactor: 1, cohesion: 0.9,
  defenderArtillery: true, ...extra,
});
const CREW_MORALE = 72;

test('frontal charge reaching the guns breaks the crew at impact', () => {
  const front = crew();
  // Before this lane the same inputs capped at 7.8 casualties (30%)
  // and 34 shock: morale 72 -> 38, crew stands and keeps serving.
  assert.ok(front.casualties / 26 >= 0.45,
    `frontal crew loss ${(100 * front.casualties / 26).toFixed(0)}% should maul the battery`);
  assert.ok(CREW_MORALE - front.moraleShock < 22,
    `morale after ${CREW_MORALE - front.moraleShock} should be through the rout floor`);
  assert.ok(front.cavCasualties / 36 < 0.03,
    'crew sidearms do not stop horse');
  const abandon = crewAbandonRead({
    impactCasFrac: front.casualties / 26,
    moraleAfter: CREW_MORALE - front.moraleShock,
  });
  assert.ok(abandon.abandon, abandon.reason);
});

test('flank and rear are worse than frontal, rear worst', () => {
  const front = crew(), flank = crew({ flank: true }),
    rear = crew({ flank: true, rear: true });
  assert.ok(flank.casualties > front.casualties);
  assert.ok(rear.casualties > flank.casualties);
  assert.ok(rear.moraleShock > flank.moraleShock);
  assert.ok(flank.moraleShock > front.moraleShock);
  assert.ok(rear.casualties / 26 >= 0.65, 'rear hit guts the crew');
});

test('canister discharge blunts the impact but does not save the crew', () => {
  const front = crew(), canister = crew({ volleyAtPointBlank: true });
  assert.ok(canister.casualties < front.casualties * 0.75,
    'point-blank canister shakes the charge before contact');
  assert.ok(canister.cavCasualties > front.cavCasualties * 4,
    'the discharge itself is where cavalry pays frontally');
  assert.ok(CREW_MORALE - canister.moraleShock < 30,
    'horse that survives canister and reaches the guns still breaks the crew');
});

test('weak or short-runup charge does not wreck a steady crew', () => {
  const weak = crew({ speed: 4, burstFactor: 0.4 });
  assert.ok(weak.casualties / 26 < 0.15);
  assert.ok(CREW_MORALE - weak.moraleShock > 45);
  assert.ok(!crewAbandonRead({
    impactCasFrac: weak.casualties / 26,
    moraleAfter: CREW_MORALE - weak.moraleShock,
  }).abandon);
});

test('protected guns: support infantry is the counter', () => {
  const support = artillerySupportStrength([
    { men: 64, dist: 30, formed: true, morale: 74 },
  ]);
  assert.ok(support > 0.8, `line beside guns support ${support}`);
  const open = crew(), covered = crew({ artillerySupport: support });
  assert.ok(covered.casualties < open.casualties * 0.55,
    `covered crew loss ${covered.casualties.toFixed(1)} vs open ${open.casualties.toFixed(1)}`);
  assert.ok(CREW_MORALE - covered.moraleShock > 30,
    'protected crew wavers but stands');
  assert.ok(covered.cavCasualties > open.cavCasualties * 3,
    'support bayonets make cavalry pay at the guns');
  assert.ok(!crewAbandonRead({
    impactCasFrac: covered.casualties / 26,
    moraleAfter: CREW_MORALE - covered.moraleShock, support,
  }).abandon, 'protected crew does not abandon');
  // Square at the shoulder is full cover; distant/running/routing
  // friends are not cover at all.
  assert.equal(artillerySupportStrength([
    { men: 64, dist: 30, formed: true, squareLike: true, morale: 74 },
  ]), 1);
  assert.ok(artillerySupportStrength([
    { men: 64, dist: 60, formed: true, morale: 74 },
  ]) < 0.3);
  assert.equal(artillerySupportStrength([
    { men: 64, dist: 20, formed: true, routing: true },
  ]), 0);
  assert.equal(artillerySupportStrength([
    { men: 36, dist: 20, formed: true, mounted: true },
    { men: 26, dist: 20, formed: true, artillery: true },
  ]), 0);
});

test('canister discipline saves the load for closing cavalry', () => {
  const disc = (range, extra = {}) => canisterDiscipline({
    range, canisterRange: 110, targetMounted: true, closingSpeed: 7,
    angleAbs: 0.1, loaded: true, reloadSeconds: 38, ...extra,
  });
  // 180 m out at 7 m/s: firing round shot now (38 s reload) forfeits
  // canister entirely - hold the load, traverse, fire inside 93 m.
  assert.deepEqual(
    (({ mode, holdFire }) => ({ mode, holdFire }))(disc(180)),
    { mode: 'canister', holdFire: true });
  assert.equal(disc(120).holdFire, true);
  assert.deepEqual(
    (({ mode, holdFire }) => ({ mode, holdFire }))(disc(80)),
    { mode: 'canister', holdFire: false });
  assert.equal(disc(40).mode, 'canister');
  // Distant horse: round shot is still correct.
  assert.equal(disc(320).mode, 'round');
  // Already reloading: nothing to hold, next load is canister.
  assert.equal(disc(150, { loaded: false }).holdFire, false);
  assert.equal(disc(150, { loaded: false }).mode, 'canister');
  // Rear approach too close to traverse onto: no held load, the
  // flank/rear charge is answered by support or not at all.
  const rear = disc(45, { angleAbs: 3.0 });
  assert.equal(rear.mode, 'round');
  assert.equal(rear.holdFire, false);
  // Flank horse seen far out can be traversed onto; close flank
  // horse cannot - the battery is caught facing the wrong way.
  assert.equal(disc(140, { angleAbs: 1.57 }).mode, 'canister');
  assert.equal(disc(70, { angleAbs: 1.57 }).mode, 'round');
  // Ordinary targets keep the old close-range canister rule.
  assert.equal(canisterDiscipline({
    range: 70, canisterRange: 110, targetMounted: false,
    closingSpeed: 0, angleAbs: 0, loaded: true, reloadSeconds: 38,
  }).mode, 'canister');
  assert.equal(canisterDiscipline({
    range: 200, canisterRange: 110, targetMounted: false,
    closingSpeed: 0, angleAbs: 0, loaded: true, reloadSeconds: 38,
  }).mode, 'round');
  // Bolt throwers / bombards have no canister to save.
  assert.equal(canisterDiscipline({
    range: 60, canisterRange: 0, targetMounted: true,
    closingSpeed: 7, angleAbs: 0, loaded: true, reloadSeconds: 16,
  }).mode, 'round');
});

test('silenced and captured reads', () => {
  const base = {
    captured: false, crewState: 'steady', crewAliveFrac: 1,
    enemyMountedDist: Infinity, crewEngagedMounted: false,
  };
  assert.ok(!gunsSilencedRead(base).silenced);
  assert.ok(gunsSilencedRead({ ...base, crewState: 'routing' }).silenced);
  assert.ok(gunsSilencedRead({ ...base, crewAliveFrac: 0.2 }).silenced);
  assert.ok(gunsSilencedRead({ ...base, enemyMountedDist: 12 }).silenced);
  assert.ok(gunsSilencedRead({ ...base, crewEngagedMounted: true }).silenced);
  assert.ok(gunsSilencedRead({ ...base, captured: true }).silenced);
  // Capture needs horse unopposed on the battery, crew gone, no support.
  assert.ok(gunCaptureRead({
    secondsCavOnGuns: 20, support: 0, crewGone: true,
  }).captured);
  assert.ok(!gunCaptureRead({
    secondsCavOnGuns: 20, support: 0.8, crewGone: true,
  }).captured, 'protected battery is contested, not captured');
  assert.ok(!gunCaptureRead({
    secondsCavOnGuns: 5, support: 0, crewGone: true,
  }).captured);
  assert.ok(!gunCaptureRead({
    secondsCavOnGuns: 60, support: 0, crewGone: false,
  }).captured);
});

test('melee grind around the pieces favours horse, support steadies crew', () => {
  const sabre = gunCrewMeleeFactor({
    attackerMounted: true, defenderArtillery: true,
    attackerArtillery: false, defenderMounted: false,
  });
  const sabreCovered = gunCrewMeleeFactor({
    attackerMounted: true, defenderArtillery: true,
    attackerArtillery: false, defenderMounted: false, support: 0.9,
  });
  const crewAnswer = gunCrewMeleeFactor({
    attackerMounted: false, defenderArtillery: false,
    attackerArtillery: true, defenderMounted: true,
  });
  assert.ok(sabre > 2, `sabre grind x${sabre}`);
  assert.ok(sabreCovered < sabre * 0.65);
  assert.ok(crewAnswer < 0.4);
  assert.equal(gunCrewMeleeFactor({
    attackerMounted: true, defenderArtillery: false,
    attackerArtillery: false, defenderMounted: false,
  }), 1, 'ordinary cavalry-vs-foot grind unchanged');
});

test('formed foot impact unchanged by the crew model', () => {
  // Same horse, 64-man line: crew model must not move formed foot;
  // shock is the tuning-longer value (coeff 7.5, was 23.58 at x9).
  const foot = chargeImpact({
    cavMen: 36, speed: 8.2, defenderMen: 64, square: false, flank: false,
    volleyAtPointBlank: false, defenderQuality: 0.9, defenderRanks: 3,
    burstFactor: 1, cohesion: 0.9,
  });
  assert.ok(Math.abs(foot.casualties - 9.22) < 0.05, `${foot.casualties}`);
  assert.ok(Math.abs(foot.moraleShock - 19.65) < 0.1, `${foot.moraleShock}`);
});

test('combat and AI actually run the model', () => {
  const combat = readFileSync(new URL('../src/combat.ts', import.meta.url), 'utf8');
  const ai = readFileSync(new URL('../src/ai.ts', import.meta.url), 'utf8');
  // Impact, abandonment, silenced/capture, discipline, traverse gate.
  assert.match(combat, /defenderArtillery: !!def\.def\.artillery/);
  assert.match(combat, /crewAbandonRead\(/);
  assert.match(combat, /abandons its guns/);
  assert.match(combat, /gunsSilencedRead\(/);
  assert.match(combat, /gunCaptureRead\(/);
  assert.match(combat, /holding canister for closing cavalry/);
  assert.match(combat, /traversing guns/);
  assert.match(combat, /gunCrewMeleeFactor\(/);
  // Player ammunition stays manual: discipline mode is AI-gated.
  assert.match(combat, /const aiGuns = G\.aiVsAi \|\| u\.side !== G\.playerSide/);
  // AI: discipline ammo, protected guns unattractive to flank horse,
  // support foot interposes for the battery.
  assert.match(ai, /artilleryDiscipline\(u\)/);
  assert.match(ai, /130 - 165 \* artillerySupport\(e\)/);
  assert.match(ai, /guardingGuns/);
});
