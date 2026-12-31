// #43 step 5 (AI area): behavior replacements for the source-text
// wiring test that used to end ai-order-feedback.test.mjs. Each test
// drives the real game (app harness) and checks what a regiment or
// the player-facing text does, not how ai.ts/input.ts/hud.ts/
// morale.ts are worded. The pure rules (commit latches, stickiness,
// hysteresis bands, ack wording, rout/rally reads) stay covered by
// ai-order-feedback.test.mjs function tests; these prove the game
// actually uses them.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { closeApp, openApp } from './app-harness.mjs';

let app;
before(async () => { app = await openApp(); });
after(async () => { await closeApp(app); });

/** Quiet custom field: everyone parked at the edges with ammo, awake,
 *  nobody shooting. Objective type set to 'hold' so the army
 *  commander (custom rout battles only) does not pre-empt the plan
 *  branches under test. fn(mine, foe, T) runs in the page. */
const scene = fn => app.battle('custom', 'a', 7).then(() => app.eval(src => {
  const T = window.T, G = T.G;
  G.scenario.objective = { ...G.scenario.objective, type: 'hold' };
  G.units.forEach((x, i) => {
    x.x = -220 + (i % 20) * 4; x.z = x.side === 'a' ? 165 : -165;
    x.morale = 80; x.fireAtWill = false; x.ammo = 30; x.engaged = false;
    x.aiTimer = 0; x.awake = true; x.revealed = true; x.hidden = false;
  });
  const mine = G.units.filter(x => x.side === 'a');
  const foe = G.units.filter(x => x.side === 'b');
  return (0, eval)(`(${src})`)(mine, foe, T);
}, String(fn)));
/** Scene with values baked in (page eval cannot see closures). */
const sceneWith = (vals, body) => scene(new Function(
  'mine', 'foe', 'T', `const V = ${JSON.stringify(vals)}; ${body}`));

/** Same quiet field as an AI-vs-AI observer battle, so the event
 *  journal is live and readable via observerState(). AI orders are
 *  frozen (aiTimer) so only morale/journal transitions happen. */
const observerScene = fn => app.battle('custom', 'ai', 7).then(() => app.eval(src => {
  const T = window.T, G = T.G;
  G.scenario.objective = { ...G.scenario.objective, type: 'hold' };
  G.units.forEach((x, i) => {
    x.x = -220 + (i % 20) * 4; x.z = x.side === 'a' ? 165 : -165;
    x.morale = 80; x.fireAtWill = false; x.ammo = 30; x.engaged = false;
    x.aiTimer = 999; x.awake = true; x.revealed = true; x.hidden = false;
  });
  const mine = G.units.filter(x => x.side === 'a');
  const foe = G.units.filter(x => x.side === 'b');
  return (0, eval)(`(${src})`)(mine, foe, T);
}, String(fn)));

/** Rout setup shared by the journal tests: a regiment with heavy
 *  losses and an enemy in its rear breaks in the real game (the same
 *  causes the rout toast test names). Leaves u routing, e the rear
 *  enemy, after a baseline second so the journal has a prior
 *  snapshot to diff against. */
const routInGame = `
  const u = mine.find(x => x.def.missile && !x.def.mounted && !x.def.general);
  const e = foe.find(x => !x.def.mounted && !x.def.general);
  Object.assign(u, { x: 0, z: 60, facing: 0 });
  Object.assign(e, { x: 0, z: 85 }); // enemy in the rear
  u.casualties = Math.floor(u.initial * 0.6);
  u.men.slice(0, u.casualties).forEach(m => { m.alive = false; });
  window.__game.simulate(1); // baseline journal snapshot, still steady
  u.morale = 2;
  window.__game.simulate(1); // breaks: rout reason stored + journalled`;

const aiFoot = `
  const u = foe.find(x => !x.def.mounted && !x.def.general && !x.def.artillery);
  const e = mine.find(x => !x.def.general);
  Object.assign(u, { x: 0, z: -60, formation: 'line', committed: V.committed });
  Object.assign(e, { x: 0, z: 120 });`;

test('committed reserve advances after its trigger clears; uncommitted waits', async () => {
  const run = committed => sceneWith({ committed }, `
    ${aiFoot} u.plan = 'reserve';
    window.__game.simulate(3);
    return { committed: u.committed, order: u.order, z: u.z };`);
  const latched = await run(true);
  const waiting = await run(false);
  assert.equal(latched.committed, true, 'committed reserve stays committed');
  assert.ok(latched.z > -58,
    `expected committed reserve to advance south from z=-60, actual z=${latched.z} order=${latched.order}`);
  assert.equal(waiting.committed, false, 'uncommitted reserve does not commit at 180m');
  assert.equal(waiting.z, -60,
    `expected uncommitted reserve to wait at z=-60, actual z=${waiting.z}`);
});

test('committed counterattack advances after its trigger clears; uncommitted waits', async () => {
  const run = committed => sceneWith({ committed }, `
    ${aiFoot} u.plan = 'counterattack';
    window.__game.simulate(3);
    return { committed: u.committed, order: u.order, z: u.z };`);
  const latched = await run(true);
  const waiting = await run(false);
  assert.equal(latched.committed, true, 'committed counterattack stays committed');
  assert.ok(latched.z > -58,
    `expected committed counterattack to advance south from z=-60, actual z=${latched.z} order=${latched.order}`);
  assert.equal(waiting.committed, false, 'uncommitted counterattack does not commit at 180m');
  assert.equal(waiting.z, -60,
    `expected uncommitted counterattack to wait at z=-60, actual z=${waiting.z}`);
});

test('flank cavalry keeps its target when a near-equal one scores slightly better', async () => {
  const out = await scene((mine, foe) => {
    const u = foe.find(x => x.def.mounted && !x.def.general);
    const t1 = mine.find(x => x.def.missile && !x.def.mounted);
    const t2 = mine.filter(x => x.def.missile && !x.def.mounted)[1];
    Object.assign(u, { x: 0, z: -60, plan: 'flank', committed: true,
      target: t1, order: 'attack' });
    Object.assign(t1, { x: -30, z: 40, facing: 0, formation: 'line' });
    // 4m closer than t1: raw score a few points better, inside the
    // stickiness margin, so the pick must not flip.
    Object.assign(t2, { x: 26, z: 40, facing: 0, formation: 'line' });
    window.__game.simulate(2);
    return { target: u.target?.id, t1: t1.id, t2: t2.id };
  });
  assert.equal(out.target, out.t1,
    `expected flank target to stay ${out.t1}, actual ${out.target} (near-equal was ${out.t2})`);
});

test('square forms at 80m from cavalry, holds in the band, unforms past it', async () => {
  const out = await scene((mine, foe) => {
    const u = foe.find(x => !x.def.mounted && x.def.formations.includes('square'));
    const cav = mine.find(x => x.def.mounted);
    Object.assign(u, { x: 0, z: -60, plan: 'hold', formation: 'line', facing: Math.PI });
    Object.assign(cav, { x: 0, z: 20, target: u }); // 80m, riding at u
    window.__game.simulate(2);
    const formed = u.formation;
    cav.z = 40; // 100m: inside the 88-118 hysteresis band
    window.__game.simulate(2);
    const band = u.formation;
    cav.z = 90; // 150m: past the unform line
    window.__game.simulate(2);
    return { formed, band, after: u.formation };
  });
  assert.equal(out.formed, 'square', `expected square at 80m, actual ${out.formed}`);
  assert.equal(out.band, 'square', `expected square held at 100m, actual ${out.band}`);
  assert.equal(out.after, 'line', `expected unformed at 150m, actual ${out.after}`);
});

test('testudo forms under archers, holds in the band, unforms past it', async () => {
  const out = await scene((mine, foe) => {
    const u = foe.find(x => !x.def.mounted && !x.def.general && !x.def.artillery);
    const archer = mine.find(x => x.def.missile && !x.def.mounted);
    if (!u.def.formations.includes('testudo')) u.def.formations.push('testudo');
    Object.assign(u, { x: 0, z: -60, plan: 'hold', formation: 'line', facing: Math.PI });
    Object.assign(archer, { x: 0, z: 100 }); // 160m, inside form line 175
    window.__game.simulate(2);
    const formed = u.formation;
    archer.z = 130; // 190m: inside the 175-205 band
    window.__game.simulate(2);
    const band = u.formation;
    archer.z = 165; // 225m: past the unform line
    window.__game.simulate(2);
    return { formed, band, after: u.formation };
  });
  assert.equal(out.formed, 'testudo', `expected testudo at 160m, actual ${out.formed}`);
  assert.equal(out.band, 'testudo', `expected testudo held at 190m, actual ${out.band}`);
  assert.equal(out.after, 'line', `expected unformed at 225m, actual ${out.after}`);
});

test('move order ack on the info bar names the distance', async () => {
  const out = await scene((mine, foe, T) => {
    const u = mine.find(x => x.def.missile && !x.def.mounted && !x.def.general);
    Object.assign(u, { x: 0, z: 60, facing: 0 });
    T.hud.selectUnits([u]);
    T.input.issueOrderAt(0, 0, null, 0);
    return { info: document.getElementById('infoBar').textContent, order: u.order };
  });
  assert.match(out.info, /moving 60m/,
    `expected move ack with distance, actual "${out.info}"`);
});

test('attack order ack toast names target, distance and range state', async () => {
  const out = await scene((mine, foe, T) => {
    const u = mine.find(x => x.def.missile && !x.def.mounted && !x.def.general);
    const e = foe.find(x => !x.def.mounted && !x.def.general);
    Object.assign(u, { x: 0, z: 40, facing: 0 });
    Object.assign(e, { x: 0, z: -40 });
    window.__game.simulate(1); // visibility tracker sees the enemy
    T.hud.selectUnits([u]);
    document.getElementById('toasts').innerHTML = '';
    T.input.issueOrderAt(e.x, e.z, null, 0);
    return { toast: document.getElementById('toasts').textContent, order: u.order };
  });
  assert.match(out.toast, /firing on .* \(80m, in range\)/,
    `expected attack ack toast, actual "${out.toast}"`);
});

test('formation preview label names why the ground is blocked', async () => {
  const out = await scene((mine, foe, T) => {
    const u = mine.find(x => x.def.missile && !x.def.mounted && !x.def.general);
    Object.assign(u, { x: 0, z: 60, facing: 0 });
    T.hud.selectUnits([u]);
    const farm = T.G.features.find(f => f.def.kind === 'building' && f.def.label);
    T.input.updateFormationPreview(farm.def.x, farm.def.z, 0, 40);
    return { label: document.getElementById('formationDragLabel').textContent,
      farm: farm.def.label };
  });
  assert.ok(out.label.includes(`BLOCKED: ${out.farm}`),
    `expected preview to name the blocker "${out.farm}", actual "${out.label}"`);
});

test('rout toast and unit card name why the regiment broke', async () => {
  const out = await scene((mine, foe, T) => {
    const u = mine.find(x => x.def.missile && !x.def.mounted && !x.def.general);
    const e = foe.find(x => !x.def.mounted && !x.def.general);
    Object.assign(u, { x: 0, z: 60, facing: 0 });
    Object.assign(e, { x: 0, z: 85 }); // enemy in the rear
    u.casualties = Math.floor(u.initial * 0.6);
    u.men.slice(0, u.casualties).forEach(m => { m.alive = false; });
    document.getElementById('toasts').innerHTML = '';
    u.morale = 2;
    window.__game.simulate(1);
    T.hud.selectUnits([u]);
    window.__game.simulate(0.5);
    return { state: u.state,
      toast: document.getElementById('toasts').textContent,
      cards: document.getElementById('unitCards').innerText };
  });
  assert.equal(out.state, 'routing', `expected routing, actual ${out.state}`);
  assert.match(out.toast, /routing - heavy losses, enemy in the rear/,
    `expected rout toast naming causes, actual "${out.toast}"`);
  assert.match(out.cards, /Heavy losses, enemy in the rear/,
    'expected unit card to name the rout causes');
});

test('selected panel names the rally blocker for a routing regiment', async () => {
  const out = await scene((mine, foe, T) => {
    const u = mine.find(x => x.def.missile && !x.def.mounted && !x.def.general);
    Object.assign(u, { x: 0, z: 100, state: 'routing', shattered: false,
      morale: 30, routSince: T.G.battleTime - 50 });
    T.hud.selectUnits([u]);
    T.G.selExpanded = true; // factors line lives in Details
    window.__game.simulate(0.5);
    T.hud.updateSelPanel();
    return { factors: document.querySelector('[data-ss="factors"]')?.textContent ?? '' };
  });
  assert.match(out.factors, /morale still too low/,
    `expected panel rally blocker, actual "${out.factors}"`);
});

test('selected panel names the current move order and distance to go', async () => {
  const out = await scene((mine, foe, T) => {
    const u = mine.find(x => x.def.missile && !x.def.mounted && !x.def.general);
    Object.assign(u, { x: 0, z: 60, facing: 0 });
    T.hud.selectUnits([u]);
    T.input.issueOrderAt(0, 0, null, 0);
    T.G.selExpanded = true;
    window.__game.simulate(0.5);
    T.hud.updateSelPanel();
    return { factors: document.querySelector('[data-ss="factors"]')?.textContent ?? '',
      order: u.order };
  });
  assert.match(out.factors, /order: moving, \d+m to go/,
    `expected panel order read, actual "${out.factors}"`);
});

test('journal entry names the rout and rally reasons', async () => {
  const out = await scene((mine, foe, T) => {
    const snap = (state, routReason, rallyReason) => [{
      id: 1, name: 'Line Infantry', side: 'a', state, shattered: false,
      generalDead: false, general: false, routReason, rallyReason,
      nearGeneral: false, ammoMode: '' }];
    const world = { engagedAny: false, ambush: false, gatehouse: false,
      gateDestroyed: false, objectivePhase: '', supplies: false,
      sultan: false, winner: '', alarmBand: 0, winReason: '' };
    const rout = T.hud.diffObserverEvents(
      snap('steady', '', ''), snap('routing', 'heavy losses', ''),
      world, world, 60, 'A', 'B');
    const rally = T.hud.diffObserverEvents(
      snap('routing', 'heavy losses', 'morale still too low'),
      snap('steady', '', 'morale still too low'),
      world, world, 90, 'A', 'B');
    return { rout: rout.map(e => e.text), rally: rally.map(e => e.text) };
  });
  assert.ok(out.rout.some(t => t.includes('heavy losses')),
    `expected journal rout entry naming cause, actual ${JSON.stringify(out.rout)}`);
  assert.ok(out.rally.some(t => t.includes('morale still too low')),
    `expected journal rally entry naming blocker, actual ${JSON.stringify(out.rally)}`);
});

// Review follow-up (PR #62): the three rules below were only checked
// by hand-made snapshots / pure functions. Each now drives the real
// game so the wiring itself is what passes or fails.

test('journal rout entry from a real rout names why the regiment broke', async () => {
  const out = await observerScene(new Function('mine', 'foe', 'T', `
    ${routInGame}
    return { state: u.state, name: u.name,
      events: window.__game.observerState().events.map(ev => ev.text) };`));
  assert.equal(out.state, 'routing', `expected routing, actual ${out.state}`);
  assert.ok(out.events.some(t => t.includes(out.name)
      && t.includes('breaking and routing - heavy losses, enemy in the rear')),
    `expected journal rout entry naming causes for ${out.name}, actual ${JSON.stringify(out.events)}`);
});

test('journal rally entry from a real rally names why it rallied', async () => {
  const out = await observerScene(new Function('mine', 'foe', 'T', `
    ${routInGame}
    const gen = mine.find(x => x.def.general);
    Object.assign(e, { x: 0, z: -165 }); // rear enemy gone
    Object.assign(gen, { x: u.x + 15, z: u.z, state: 'steady' });
    // Long broken, morale recovered, general at hand: rallies on the
    // next morale tick. moraleTimer offsets that tick from the
    // journal's 0.5s sampling so the general can be moved away
    // before the rally is journalled (near the general, the journal
    // says so instead of naming the stored rally reason).
    Object.assign(u, { shattered: false, morale: 60,
      routSince: T.G.battleTime - 50, moraleTimer: 0.25 });
    for (let i = 0; i < 40 && u.state === 'routing'; i++)
      window.__game.simulate(0.05);
    const rallied = u.state;
    Object.assign(gen, { x: 220, z: 165 });
    window.__game.simulate(1); // journal samples the rally
    return { rallied, state: u.state, name: u.name,
      events: window.__game.observerState().events.map(ev => ev.text) };`));
  assert.notEqual(out.rallied, 'routing',
    `expected regiment to rally, actual state ${out.rallied}`);
  assert.ok(out.events.some(t => t.includes(out.name)
      && t.includes('rallying around the general')),
    `expected journal rally entry naming the stored rally reason for ${out.name}, actual ${JSON.stringify(out.events)}`);
});

test('uncommitted reserve commits once enough friends are engaged', async () => {
  const run = engaged => sceneWith({ engaged }, `
    const G = T.G;
    ${aiFoot} u.plan = 'reserve'; u.committed = false;
    G.units.forEach(x => { x.aiTimer = 999; }); u.aiTimer = 0;
    const alive = x => x.men.filter(m => m.alive).length;
    let intended = 0;
    if (V.engaged) {
      // Real melee contact for over half the foe's men (reserve
      // commit line is 35% engaged), far from the reserve so the
      // enemy-distance and clock triggers stay clear: nearest enemy
      // is the melee line at z=103, 163m from the reserve.
      const total = foe.reduce((s, x) => s + alive(x), 0);
      const friends = foe.filter(x => x !== u && !x.def.general)
        .sort((p, q) => alive(q) - alive(p));
      const partners = mine.filter(x => !x.def.general);
      let engagedMen = 0, i = 0;
      for (const f of friends) {
        if (engagedMen >= total * 0.5 || i >= partners.length) break;
        Object.assign(f, { x: -100 + i * 20, z: 97, facing: Math.PI });
        Object.assign(partners[i], { x: -100 + i * 20, z: 103, facing: 0 });
        engagedMen += alive(f); i++;
      }
      intended = engagedMen / total;
    }
    window.__game.simulate(4);
    const fighting = foe.filter(x => x.state !== 'routing'
      && x.state !== 'destroyed' && x.state !== 'escaped');
    const share = fighting.filter(x => x.engaged)
      .reduce((s, x) => s + alive(x), 0)
      / Math.max(1, fighting.reduce((s, x) => s + alive(x), 0));
    return { committed: u.committed, order: u.order, z: u.z,
      intended, share };`);
  const engaged = await run(true);
  const waiting = await run(false);
  assert.ok(engaged.intended >= 0.5,
    `setup: expected over half the foe engaged, actual intended share ${engaged.intended}`);
  assert.ok(engaged.share >= 0.35,
    `setup: expected engaged share at/above the 35% commit line, actual ${engaged.share}`);
  assert.equal(engaged.committed, true,
    `expected reserve to commit once friends engaged, actual committed=${engaged.committed} z=${engaged.z} order=${engaged.order}`);
  assert.ok(engaged.z > -59,
    `expected committed reserve to advance from z=-60, actual z=${engaged.z}`);
  assert.equal(waiting.committed, false,
    'uncommitted reserve does not commit with nobody engaged');
  assert.equal(waiting.z, -60,
    `expected uncommitted reserve to wait at z=-60, actual z=${waiting.z}`);
});
