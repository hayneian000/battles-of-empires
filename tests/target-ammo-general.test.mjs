// Lane Q: target switch/hold + friendly-fire hold, ammunition
// choices (melee / withdraw / resupply at own wagons), general
// radius rally/death, army-rout collapse adjudication.
// Pure rules live in src/command.ts (imports nothing) and are
// exercised exactly as the game runs them; seeded sweeps assert the
// invariants across many generated situations, and wiring into
// combat/ai/morale/objectives/orders (sim code) is asserted as a
// static contract; the HUD and render half runs in the real app.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { closeApp, openApp } from './app-harness.mjs';
import {
  ammoChoice, armyCollapse, collapseReasonText, collapseThreshold,
  fireTargetScore, friendlyFireHold, generalDeathShock, generalRadius,
  pickFireTarget, rallyReady, resupplyRatePerS, segmentDistance,
  supplyOwnerSide, GENERAL_RADIUS_M, TARGET_DWELL_S,
} from '../src/command.ts';
import { mulberry32 } from '../src/ballistics.ts';

let app;
before(async () => { app = await openApp(); });
after(closeApp);

const src = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');
const combat = src('../src/combat.ts');
const ai = src('../src/ai.ts');
const morale = src('../src/morale.ts');
const objectives = src('../src/objectives.ts');
const orders = src('../src/orders.ts');

const cand = (id, over = {}) => ({
  id, dist: 100, men: 50, state: 'steady', artillery: false,
  general: false, mounted: false, dense: false,
  engagedWithFriendly: false, exposure: 1, ...over,
});

// ------------------------------------------------------------- targeting
test('target: ordered target is held against a better challenger', () => {
  const pick = pickFireTarget(
    [cand(1, { dist: 140, men: 30 }), cand(2, { dist: 50, men: 90 })],
    { rangeM: 165, now: 100, incumbentId: 2, incumbentSince: 0, orderedId: 1 });
  assert.deepEqual(pick, { id: 1, switched: true, reason: 'ordered' });
});

test('target: incumbent held through dwell, switches on clear score edge', () => {
  const cands = [cand(1, { dist: 130, men: 40 }), cand(2, { dist: 60, men: 80 })];
  const early = pickFireTarget(cands, {
    rangeM: 165, now: 5, incumbentId: 1, incumbentSince: 0 });
  assert.equal(early.id, 1, 'dwell holds the incumbent');
  assert.equal(early.reason, 'hold-incumbent');
  const late = pickFireTarget(cands, {
    rangeM: 165, now: TARGET_DWELL_S + 1, incumbentId: 1, incumbentSince: 0 });
  assert.equal(late.id, 2, 'clearly better target steals the volleys');
  assert.equal(late.reason, 'switch-score');
  // Marginal challenger never steals, even after the dwell.
  const marginal = pickFireTarget(
    [cand(1, { dist: 100, men: 50 }), cand(2, { dist: 95, men: 52 })],
    { rangeM: 165, now: 100, incumbentId: 1, incumbentSince: 0 });
  assert.equal(marginal.id, 1, 'no flip-flop on a marginal edge');
});

test('target: closing cavalry switches immediately, routers deprioritised', () => {
  const threat = pickFireTarget(
    [cand(1, { dist: 140 }), cand(2, { dist: 40, mounted: true })],
    { rangeM: 165, now: 2, incumbentId: 1, incumbentSince: 0 });
  assert.deepEqual(threat, { id: 2, switched: true, reason: 'switch-threat' });
  // Incumbent routed, formed enemy in range: stop shooting routers.
  const offRouters = pickFireTarget(
    [cand(1, { dist: 70, state: 'routing' }), cand(2, { dist: 110 })],
    { rangeM: 165, now: 30, incumbentId: 1, incumbentSince: 0 });
  assert.equal(offRouters.id, 2);
  // Routers alone still get shot (pursuit fire), gone target re-picks.
  assert.equal(pickFireTarget([cand(3, { state: 'routing' })],
    { rangeM: 165, now: 0 }).id, 3);
  const gone = pickFireTarget([cand(4)],
    { rangeM: 165, now: 0, incumbentId: 9, incumbentSince: 0 });
  assert.equal(gone.reason, 'target-gone');
  assert.equal(pickFireTarget([], { rangeM: 165, now: 0 }).id, null);
  assert.ok(fireTargetScore(cand(1, { state: 'wavering' }), 165)
    > fireTargetScore(cand(1), 165), 'wavering worth finishing');
  assert.ok(fireTargetScore(cand(1, { engagedWithFriendly: true }), 165)
    < fireTargetScore(cand(1), 165) * 0.4, 'melee-masked target poor value');
});

test('target seeded sweep: pick is always valid, ordered always wins', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const rng = mulberry32(seed * 7919);
    const cands = Array.from({ length: 8 }, (_, i) => cand(i + 1, {
      dist: 20 + rng() * 220, men: 5 + rng() * 110,
      state: ['steady', 'wavering', 'routing', 'destroyed'][Math.floor(rng() * 4)],
      artillery: rng() < 0.2, mounted: rng() < 0.3, dense: rng() < 0.2,
      engagedWithFriendly: rng() < 0.3, exposure: rng(),
    }));
    const ordered = cands.find(c => c.state !== 'destroyed' && c.dist <= 165);
    const pick = pickFireTarget(cands, {
      rangeM: 165, now: rng() * 60,
      incumbentId: 1 + Math.floor(rng() * 8), incumbentSince: 0,
      orderedId: ordered?.id ?? null,
    });
    if (ordered) assert.equal(pick.id, ordered.id, `seed ${seed}: ordered held`);
    if (pick.id != null) {
      const got = cands.find(c => c.id === pick.id);
      assert.ok(got.state !== 'destroyed' && got.dist <= 165 * 1.02,
        `seed ${seed}: pick valid`);
    }
    // No flip-flop: re-picking with the winner as fresh incumbent
    // inside the dwell keeps the same target (unless ordered away).
    if (pick.id != null && !ordered) {
      const again = pickFireTarget(cands, {
        rangeM: 165, now: 3, incumbentId: pick.id, incumbentSince: 0 });
      assert.equal(again.id, pick.id, `seed ${seed}: dwell stability`);
    }
  }
});

test('friendly-fire hold: flat strict, bows over, canister strictest', () => {
  const base = { friendlyNearTargetM: Infinity, friendlyInCorridorM: Infinity };
  const musket = { arc: 0, smoke: 1, artillery: false, canister: false };
  assert.equal(friendlyFireHold({ ...musket, ...base }).hold, false);
  assert.match(friendlyFireHold({ ...musket, ...base, friendlyNearTargetM: 12 }).reason,
    /friends in the melee/);
  assert.match(friendlyFireHold({ ...musket, ...base, friendlyInCorridorM: 6 }).reason,
    /line of fire/);
  const bow = { arc: 1, smoke: 0, artillery: false, canister: false };
  assert.equal(friendlyFireHold({ ...bow, ...base, friendlyNearTargetM: 14 }).hold,
    false, 'archers shoot over friends into the press flank');
  assert.equal(friendlyFireHold({ ...bow, ...base, friendlyInCorridorM: 3 }).hold,
    false, 'arcing fire ignores the corridor');
  assert.equal(friendlyFireHold({ ...bow, ...base, friendlyNearTargetM: 8 }).hold,
    true, 'intermingled friends hold even bows');
  const crossbow = { arc: 0.35, smoke: 0, artillery: false, canister: false };
  assert.equal(friendlyFireHold({ ...crossbow, ...base, friendlyNearTargetM: 13 }).hold, true);
  const canister = { arc: 0, smoke: 1, artillery: true, canister: true };
  assert.equal(friendlyFireHold({ ...canister, ...base, friendlyNearTargetM: 26 }).hold, true);
  const round = { ...canister, canister: false };
  assert.equal(friendlyFireHold({ ...round, ...base, friendlyNearTargetM: 26 }).hold,
    false, 'round shot looser than canister');
  assert.equal(friendlyFireHold({ ...round, ...base, friendlyNearTargetM: 20 }).hold, true);
  // Corridor geometry: between counts, behind the target does not.
  assert.ok(segmentDistance(50, 3, 0, 0, 100, 0).dist < 4);
  assert.equal(segmentDistance(130, 0, 0, 0, 100, 0).t, 1);
});

// ------------------------------------------------------------- ammunition
const ammoBase = {
  ammo: 0, maxAmmo: 34, weaponAmmo: 34, artillery: false, mounted: false,
  melee: 0.82, plan: 'hold', objectiveType: 'rout', enemyDist: 120,
  enemyWavering: false, engaged: false, wagonDist: 80, morale: 70,
  onWall: false,
};

test('ammo: resupply at own wagons, melee when pressed, withdraw when dry and weak', () => {
  assert.equal(ammoChoice({ ...ammoBase, ammo: 20 }).choice, 'fight',
    'ammunition in hand: keep shooting');
  assert.equal(ammoChoice(ammoBase).choice, 'resupply',
    'dry longbowmen, baggage 80m behind: go back for arrows');
  assert.equal(ammoChoice({ ...ammoBase, enemyDist: 30 }).choice, 'melee',
    'enemy on top of them: hatchets out');
  assert.equal(ammoChoice({ ...ammoBase, enemyDist: 60, enemyWavering: true,
    wagonDist: null }).choice, 'melee', 'wavering enemy, no wagons: finish by hand');
  assert.equal(ammoChoice({ ...ammoBase, melee: 0.6, plan: 'screen',
    wagonDist: null }).choice, 'withdraw',
    'dry crossbowmen, no wagons: fall back on the general');
  assert.equal(ammoChoice({ ...ammoBase, wagonDist: null }).choice, 'fight',
    'holding the slope dry: stay, sidearms if reached');
  assert.equal(ammoChoice({ ...ammoBase, engaged: true }).choice, 'melee');
  assert.equal(ammoChoice({ ...ammoBase, morale: 20, enemyDist: 30 }).choice,
    'withdraw', 'dry and shaken: do not charge');
});

test('ammo: era and scenario shape (pilum, guns, walls, raid plans)', () => {
  assert.equal(ammoChoice({ ...ammoBase, weaponAmmo: 1, maxAmmo: 1 }).choice,
    'melee', 'pilum spent: the legion charges, no wagon trip');
  assert.equal(ammoChoice({ ...ammoBase, artillery: true, melee: 0.5,
    wagonDist: 150 }).choice, 'resupply', 'guns limber to the wagon park');
  assert.equal(ammoChoice({ ...ammoBase, artillery: true, melee: 0.5,
    wagonDist: null, enemyDist: 100 }).choice, 'withdraw',
    'dry guns retire, never charge');
  assert.equal(ammoChoice({ ...ammoBase, onWall: true, plan: 'wall' }).choice,
    'fight', 'wall archers stay on the wall');
  for (const plan of ['raid', 'escape', 'column', 'decoy', 'ladder', 'ambush'])
    assert.equal(ammoChoice({ ...ammoBase, plan }).choice, 'none',
      `${plan}: objective movement owns the unit`);
  assert.equal(ammoChoice({ ...ammoBase, ammo: 3, wagonDist: 30,
    enemyDist: 140 }).choice, 'resupply', 'top up in a lull, wagons close');
  assert.equal(ammoChoice({ ...ammoBase, ammo: 3, wagonDist: 30,
    enemyDist: 80 }).choice, 'fight', 'pressed: spend the last volleys');
  assert.ok(resupplyRatePerS({ artillery: false, smoke: 0 })
    > resupplyRatePerS({ artillery: false, smoke: 1 }),
    'arrow bundles faster than cartridges');
  assert.ok(resupplyRatePerS({ artillery: false, smoke: 1 })
    > resupplyRatePerS({ artillery: true, smoke: 1 }),
    'shot and shell slowest');
});

test('ammo: wagon ownership by spawn centroid (no resupply in enemy camp)', () => {
  const a = { x: 0, z: 110 }, b = { x: 0, z: -110 };
  assert.equal(supplyOwnerSide(-52, 134, a, b), 'a', 'English baggage is English');
  assert.equal(supplyOwnerSide(104, -55, a, b), 'b', 'Ottoman supply park is Ottoman');
  assert.equal(supplyOwnerSide(8, -128, { x: 0, z: -100 }, { x: 0, z: 110 }), 'a',
    'Crecy wagon park belongs to the slope defenders');
});

test('ammo seeded sweep: choice always sane for the situation', () => {
  for (let seed = 1; seed <= 60; seed++) {
    const rng = mulberry32(seed * 104729);
    const o = {
      ...ammoBase,
      ammo: Math.floor(rng() * 36), plan: ['hold', 'advance', 'screen', 'defend', 'flank'][Math.floor(rng() * 5)],
      enemyDist: 15 + rng() * 220, enemyWavering: rng() < 0.3,
      engaged: rng() < 0.2, morale: 10 + rng() * 85,
      wagonDist: rng() < 0.5 ? null : 20 + rng() * 260,
      melee: 0.45 + rng() * 0.8, artillery: rng() < 0.2,
    };
    const { choice } = ammoChoice(o);
    if (o.ammo > Math.max(2, o.maxAmmo * 0.25))
      assert.equal(choice, 'fight', `seed ${seed}: stocked units fight`);
    if (choice === 'resupply')
      assert.ok(o.wagonDist !== null && o.enemyDist > 55 && !o.engaged,
        `seed ${seed}: resupply only with wagons and no contact`);
    if (o.artillery) assert.notEqual(choice, 'melee',
      `seed ${seed}: guns never charge`);
    if (o.engaged && o.ammo <= 1) assert.equal(choice, 'melee',
      `seed ${seed}: contact means sidearms`);
  }
});

// ------------------------------------------------------------- general
test('general: one radius, rally sooner under his eye, death shock by distance', () => {
  assert.equal(GENERAL_RADIUS_M, 78);
  assert.equal(generalRadius(1), 78);
  assert.equal(generalRadius(1.25), 97.5, 'faction aura trait scales it');
  assert.equal(generalRadius(1, true), 39, 'routing general: halved');
  assert.equal(generalDeathShock(30), -16, 'saw him fall');
  assert.equal(generalDeathShock(120), -10);
  assert.equal(generalDeathShock(260), -6, 'far wing hears the rumour');
  const near = rallyReady({ routSeconds: 26, morale: 36, generalNear: true,
    enemyNear: true, shattered: false, alive: 30 });
  assert.equal(near.ready, true, 'rallies at 24s/morale 34 under his eye, enemy or not');
  const alone = rallyReady({ routSeconds: 26, morale: 36, generalNear: false,
    enemyNear: false, shattered: false, alive: 30 });
  assert.equal(alone.ready, false, 'alone needs 42s and morale 42');
  assert.equal(alone.waitSeconds, 16);
  assert.equal(rallyReady({ routSeconds: 90, morale: 80, generalNear: true,
    enemyNear: false, shattered: true, alive: 30 }).ready, false,
    'shattered never rallies');
  assert.equal(rallyReady({ routSeconds: 90, morale: 80, generalNear: false,
    enemyNear: true, shattered: false, alive: 30 }).ready, false,
    'pursuit keeps routers running');
});

test('general seeded sweep: near-general rally dominates alone', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const rng = mulberry32(seed * 31);
    const base = {
      routSeconds: rng() * 80, morale: rng() * 90,
      enemyNear: rng() < 0.5, shattered: rng() < 0.2,
      alive: 3 + Math.floor(rng() * 60),
    };
    const near = rallyReady({ ...base, generalNear: true });
    const alone = rallyReady({ ...base, generalNear: false });
    if (alone.ready) assert.ok(near.ready, `seed ${seed}: eye never hurts`);
    assert.ok(near.neededSeconds < alone.neededSeconds);
    assert.ok(generalDeathShock(rng() * 300) <= -6);
  }
});

// ------------------------------------------------------------- army rout
const collapseBase = {
  objectiveType: 'rout', battleTime: 300,
  fightingFracA: 0.8, fightingFracB: 0.8,
  routingFracA: 0, routingFracB: 0,
  generalDeadA: false, generalDeadB: false,
};

test('collapse: threshold ends the battle, no straggler hunt', () => {
  assert.equal(armyCollapse(collapseBase), null, 'both armies standing');
  const broken = armyCollapse({ ...collapseBase, fightingFracB: 0.25 });
  assert.equal(broken.collapsedSide, 'b');
  assert.equal(broken.winner, 'a');
  assert.equal(broken.kind, 'threshold');
  assert.match(collapseReasonText(broken, 'the French', 'the English'),
    /only 25% still fight \(break point 26%\)/);
  assert.equal(armyCollapse({ ...collapseBase, battleTime: 30,
    fightingFracB: 0.1 }), null, 'no spawn-instant verdict');
  assert.equal(collapseThreshold('rout', 'a'), 0.26); // tuning-longer
  assert.ok(collapseThreshold('escape', 'b') < collapseThreshold('rout', 'b'),
    'escape objectives keep their story: collapse is only a backstop');
  assert.ok(collapseThreshold('capture', 'b') < collapseThreshold('rout', 'b'),
    'citadel defenders get more rope');
});

test('collapse: routing cascade and dead general, story objectives exempt', () => {
  const cascade = armyCollapse({ ...collapseBase,
    fightingFracB: 0.38, routingFracB: 0.55 }); // tuning-longer cascade point
  assert.equal(cascade.kind, 'routing-cascade',
    'half the army routing: broken though men still live');
  const dead = armyCollapse({ ...collapseBase,
    fightingFracB: 0.33, generalDeadB: true }); // tuning-longer general point
  assert.equal(dead.kind, 'general-dead');
  assert.equal(armyCollapse({ ...collapseBase, objectiveType: 'escape',
    fightingFracB: 0.42, routingFracB: 0.5 }), null,
    'Posada: column wrecked but king out is adjudged by the exit, not cascade');
  assert.equal(armyCollapse({ ...collapseBase, objectiveType: 'raid',
    fightingFracA: 0.38, generalDeadA: true }), null,
    'raid general death is the raid check, not collapse');
  const mutual = armyCollapse({ ...collapseBase,
    fightingFracA: 0.25, fightingFracB: 0.2 });
  assert.equal(mutual.winner, 'a', 'mutual break: more men fighting holds the field');
  assert.equal(armyCollapse({ ...collapseBase,
    fightingFracA: 0.25, fightingFracB: 0.27 }), null,
    'both mauled, neither clearly broken: fight on');
});

test('collapse seeded sweep: verdicts are consistent and monotone', () => {
  for (let seed = 1; seed <= 60; seed++) {
    const rng = mulberry32(seed * 15485863);
    const o = {
      ...collapseBase,
      objectiveType: ['rout', 'survive', 'capture', 'captureHold'][Math.floor(rng() * 4)],
      fightingFracA: rng(), fightingFracB: rng(),
      routingFracA: rng() * 0.7, routingFracB: rng() * 0.7,
      generalDeadA: rng() < 0.3, generalDeadB: rng() < 0.3,
    };
    const read = armyCollapse(o);
    if (read) {
      assert.notEqual(read.winner, read.collapsedSide, `seed ${seed}`);
      const foe = read.collapsedSide === 'a' ? o.fightingFracB : o.fightingFracA;
      assert.ok(foe > read.fightingFrac, `seed ${seed}: winner stronger`);
    }
    // Monotone: weakening side b further never un-breaks b.
    const weaker = armyCollapse({ ...o,
      fightingFracB: Math.max(0, o.fightingFracB - 0.2) });
    if (read?.collapsedSide === 'b')
      assert.equal(weaker?.collapsedSide, 'b', `seed ${seed}: monotone`);
  }
});

// ------------------------------------------------------------- wiring
test('wiring: combat fire control, resupply tick, general shock', () => {
  assert.match(combat, /pickFireTarget\(fireCandidates/);
  assert.match(combat, /friendlyFireCheck\(u, target/);
  assert.match(combat, /clearAlternateTarget/);
  assert.match(combat, /if \(updateResupply\(u, dt\)\) return;/);
  assert.match(combat, /supplyOwnerSide\(f\.def\.x, f\.def\.z, ca, cb\) !== u\.side/);
  assert.match(combat, /generalDeathShock\(Math\.hypot\(f\.x - u\.x/);
  assert.match(combat, /export function assignFireTarget/);
  assert.ok(!combat.includes('target = nearestEnemy(u, Math.min(w.range'),
    'nearest-enemy flip-flop target selection gone');
});

test('wiring: AI executes ammo choices and rallies routers', () => {
  assert.match(ai, /function aiAmmoTick/);
  assert.match(ai, /if \(aiAmmoTick\(u, enemy, dEnemy\)\) return;/);
  assert.match(ai, /cs\.ammoMode = 'resupply'/);
  assert.match(ai, /cs\.ammoMode = 'withdraw'/);
  assert.match(ai, /assignFireTarget\(u\)/);
  assert.match(ai, /Rally first: ride to routing troops/);
  // player units never reach the AI ammo decision
  assert.match(ai, /aiControlled\(u\)/);
});

test('wiring: morale/objectives/orders share the command rules', () => {
  assert.match(morale, /rallyReady\(\{/);
  assert.match(morale, /generalRadius\(traitMods\(u\.side\)\.auraRadius/);
  assert.ok(!morale.includes('routSince > 42'), 'old flat rally timer gone');
  assert.match(objectives, /armyCollapse\(\{/);
  assert.match(objectives, /collapseReasonText\(collapse/);
  assert.ok(!objectives.includes("initialMen.a * .1"),
    'old 10% straggler-hunt collapse gone');
  assert.match(orders, /orderedTargetId = melee \|\| quiet \? null : target\.id/);
  assert.match(orders, /clearAmmoMode\(u\)/);
});

test('wiring: HUD ring/tooltip/journal/state words and ammo buttons', async () => {
  await app.battle('custom');
  // the general: a quiet ground ring, promoted to a labelled one on selection
  const rings = await app.eval(() => { const { G, hud, command, core } = window.T;
    const gen = G.units.find(u => u.side === 'a' && u.def.general);
    const want = command.generalRadius(core.traitMods('a').auraRadius || 1);
    const around = () => G.rangeRing.parent.children.filter(o => o.isLine && o.visible && o !== G.rangeRingInner)
      .filter(o => { const p = o.geometry.attributes.position;
        return p.count === 97 && Math.abs(Math.hypot(p.getX(0) - gen.x, p.getZ(0) - gen.z) - want) < .5; })
      .map(o => ({ bright: o === G.rangeRing, opacity: o.material.opacity }));
    hud.selectUnits([]); window.T.frame(); const idle = around();
    hud.selectUnits([gen]); document.querySelector('#selPanel [data-act="expand"]').click(); window.T.frame();
    return { want: Math.round(want), idle, picked: around(), label: G.rangeLabelText,
      panel: document.querySelector('#selPanel').textContent }; });
  assert.deepEqual(rings.idle, [{ bright: false, opacity: .22 }], 'faint ring without selecting him');
  assert.deepEqual(rings.picked, [{ bright: true, opacity: .42 }], 'selected: only the bright one');
  // Issue #21: the floating label is just "<dist> m rally"; the panel
  // keeps the full rally-radius explanation.
  assert.equal(rings.label, `${rings.want} m rally`, `label: ${rings.label}`);
  assert.ok(rings.panel.includes(`Rally radius ${rings.want}m`), `panel: ${rings.panel}`);

  // a regiment low on powder: three choices, and each one does its job
  const unit = `window.T.G.units.find(u => u.side === 'a' && u.defKey === 'lineInfRed')`;
  const low = over => app.eval((u, o) => { const { G, hud, command, input } = window.T; const x = eval(u);
    Object.assign(x, { ammo: 1, meleeMode: false, engaged: false, state: 'steady', morale: 80 }, o);
    Object.assign(command.commandState(x), { ammoMode: null, holdReason: '', fireTargetId: null });
    hud.selectUnits([x]); hud.updateSelPanel(); }, unit, over);
  const button = act => app.eval(a => { const b = document.querySelector(`#selPanel button[data-act="${a}"]`);
    return b && { text: b.textContent.trim(), aria: b.getAttribute('aria-label'), off: b.disabled }; }, act);
  await low({ ammo: 20 });
  assert.equal(await button('ammomelee'), null, 'full pouches: no ammunition choices');
  await low();
  assert.deepEqual(await button('ammomelee'), { text: '\u2694 Fight', aria: 'Fight in melee', off: false });
  assert.deepEqual(await button('ammowithdraw'), { text: '\u21a9 Withdraw', aria: 'Withdraw dry', off: false });
  assert.deepEqual(await button('resupply'), { text: '\u21ba No wagons', aria: 'Resupply: no wagons', off: true });
  const after = async act => { await app.click(`#selPanel button[data-act="${act}"]`);
    return app.eval(u => { const x = eval(u); return { mode: window.T.command.peekCommandState(x)?.ammoMode ?? null,
      melee: x.meleeMode, order: x.order, attacks: !!x.target }; }, unit); };
  assert.deepEqual(await after('ammomelee'), { mode: null, melee: true, order: 'melee', attacks: true });
  await low();
  assert.deepEqual(await after('ammowithdraw'), { mode: 'withdraw', melee: false, order: 'move', attacks: false });

  // what the regiment is doing, in words
  const reads = over => app.eval((u, o) => { const { G, hud, command } = window.T; const x = eval(u);
    Object.assign(command.commandState(x), { ammoMode: null, holdReason: '', fireTargetId: null, orderedTargetId: null });
    x.ammo = 20; x.order = 'idle'; x.target = null; x.hasDest = false; x.speedNow = 0;
    const foe = G.units.find(e => e.side === 'b'); if (o.shoot) o = { fireTargetId: foe.id };
    Object.assign(command.commandState(x), o); hud.updateHUD(true); hud.updateSelPanel();
    return { panel: document.querySelector('#selPanel').textContent, foe: foe.name,
      card: document.querySelector(`.unit-card[data-unit-id="${x.id}"]`).textContent }; }, unit, over);
  const shooting = await reads({ shoot: true });
  assert.ok(shooting.panel.includes(`shooting at ${shooting.foe}`), shooting.panel);
  const held = await reads({ holdReason: 'friends in the line of fire' });
  assert.ok(held.panel.includes('Holding fire - friends in the line of fire'), held.panel);

  // the balance bar warns before the army breaks
  const mid = await app.eval(() => { const { G, hud } = window.T; G.battleTime = 60;
    hud.updateHUD(true); const fresh = document.querySelector('#balMid').textContent;
    const was = G.initialMen.b; G.initialMen.b = was * 3; hud.updateHUD(true);
    const thin = document.querySelector('#balMid').textContent; G.initialMen.b = was; return { fresh, thin }; });
  assert.doesNotMatch(mid.fresh, /near breaking/);
  assert.match(mid.thin, /^Enemy near breaking \(\d+% fighting, breaks at \d+%\)$/);

  // the journal names the wagons and the general's eye
  const journal = await app.eval(u => { const { G, hud, command } = window.T; const x = eval(u);
    const gen = G.units.find(g => g.side === 'a' && g.def.general);
    const far = G.units.find(g => g.side === 'a' && !g.def.general && g !== x);
    far.name = 'Far Foot';
    command.commandState(x).ammoMode = null; hud.resetObserver(1, true);
    x.state = far.state = 'routing'; x.x = gen.x + 5; x.z = gen.z; far.x = gen.x + 400;
    hud.sampleObserver(true); G.battleTime += 1;
    x.state = far.state = 'wavering'; command.commandState(x).ammoMode = 'resupply'; hud.sampleObserver(true);
    return { events: hud.observerInfo().events.map(e => e.text), x: x.name, far: far.name }; }, unit);
  assert.ok(journal.events.includes(`${journal.x}: rallying under the general's eye.`), journal.events.join('\n'));
  assert.ok(journal.events.includes(`${journal.x}: falling back to the wagons to resupply.`));
  assert.ok(!journal.events.includes(`${journal.far}: rallying under the general's eye.`), 'he cannot see that far');
  assert.deepEqual(app.errors, []);
});

test("the general's card tooltip still gives his rally radius once the battle runs", async () => {
  await app.battle('custom');
  const tip = await app.eval(() => { const { G } = window.T;
    const gen = G.units.find(u => u.side === 'a' && u.def.general);
    return document.querySelector(`.unit-card[data-unit-id="${gen.id}"]`).title; });
  assert.match(tip, /Rally radius \d+m/);
});
