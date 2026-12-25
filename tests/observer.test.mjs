// Observer AI vs AI mode (Ian): watch any battle, inspect any unit
// with no orders, strength+morale graphs, event journal, take
// control either side, rematch same/new seed. Pure cores extracted
// from hud.ts/battle.ts and exercised exactly as the game runs them;
// the mode itself is played on the running app (tests/app-harness.mjs).
// Screenshots: scripts/qa-observer.mjs.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { closeApp, openApp } from './app-harness.mjs';

const hud = readFileSync(new URL('../src/hud.ts', import.meta.url), 'utf8');
const battle = readFileSync(new URL('../src/battle.ts', import.meta.url), 'utf8');

function extract(src, begin, end) {
  const a = src.indexOf(begin), b = src.indexOf(end);
  assert.ok(a >= 0 && b > a, `pure core markers ${begin}`);
  const js = ts.transpileModule(src.slice(a, b), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const mod = { exports: {} };
  new Function('module', 'exports', js)(mod, mod.exports);
  return mod.exports;
}
const { weightedMorale, diffObserverEvents, observerGraphPoints } =
  extract(hud, '// === PURE OBSERVER CORE BEGIN ===',
    '// === PURE OBSERVER CORE END ===');
const { battleSeed, nextSeed } =
  extract(battle, '// === PURE SEED CORE BEGIN ===',
    '// === PURE SEED CORE END ===');

const U = (id, name, side, state, extra = {}) => ({ id, name, side, state,
  shattered: false, generalDead: false, general: false, ...extra });
const W = (extra = {}) => ({ engagedAny: false, ambush: false, gatehouse: false,
  gateDestroyed: false, objectivePhase: 0, supplies: 0, sultan: false,
  winner: '', alarmBand: 0, ...extra });

test('journal: rout, rally, shattered, banner falls, escaped', () => {
  const prev = [U(1, 'Line A', 'a', 'steady'), U(2, 'Cav B', 'b', 'routing'),
    U(3, 'Guns A', 'a', 'steady'), U(4, 'King B', 'b', 'steady', { general: true })];
  const curr = [U(1, 'Line A', 'a', 'routing', { shattered: true }),
    U(2, 'Cav B', 'b', 'wavering'), U(3, 'Guns A', 'a', 'destroyed'),
    U(4, 'King B', 'b', 'escaped')];
  const ev = diffObserverEvents(prev, curr, W(), W(), 123, 'Wallachia', 'Hungary');
  const kinds = ev.map(e => e.kind);
  assert.ok(kinds.includes('rout') && kinds.includes('shattered'));
  assert.ok(kinds.includes('rally') && kinds.includes('banner'));
  assert.ok(kinds.includes('escaped'));
  assert.ok(ev.every(e => e.t === 123));
  assert.match(ev.find(e => e.kind === 'banner').text, /banner falls/);
});

test('journal: general down outranks banner; general rout named', () => {
  const prev = [U(1, 'Gen A', 'a', 'steady', { general: true }),
    U(2, 'Gen B', 'b', 'steady', { general: true })];
  const curr = [U(1, 'Gen A', 'a', 'destroyed', { general: true, generalDead: true }),
    U(2, 'Gen B', 'b', 'routing', { general: true })];
  const ev = diffObserverEvents(prev, curr, W(), W(), 50, 'Aland', 'Bland');
  assert.equal(ev.filter(e => e.kind === 'general').length, 1);
  assert.match(ev.find(e => e.kind === 'general').text, /Aland general has fallen/);
  assert.ok(!ev.some(e => e.kind === 'banner'), 'no double banner event for general');
  assert.match(ev.find(e => e.kind === 'rout').text, /general flees/);
});

test('journal: world events fire once on transition only', () => {
  const ev = diffObserverEvents([], [], W(), W({ engagedAny: true, ambush: true,
    gateDestroyed: true, gatehouse: true, objectivePhase: 1, supplies: 2,
    sultan: true, alarmBand: 2, winner: 'b' }), 300, 'Aland', 'Bland');
  assert.deepEqual(ev.map(e => e.kind),
    ['contact', 'ambush', 'objective', 'objective', 'objective', 'objective',
     'objective', 'objective', 'winner']);
  assert.match(ev.at(-1).text, /Bland wins/);
  // steady state: no repeats
  const again = diffObserverEvents([], [], W({ engagedAny: true, winner: 'b' }),
    W({ engagedAny: true, winner: 'b' }), 301, 'Aland', 'Bland');
  assert.equal(again.length, 0);
  // first sample (no prev world) invents nothing
  assert.equal(diffObserverEvents([], [], null, W({ engagedAny: true }), 0, 'A', 'B').length, 0);
});

test('weighted morale + graph scaling', () => {
  assert.equal(weightedMorale([{ men: 100, morale: 80 }, { men: 50, morale: 20 }]), 60);
  assert.equal(weightedMorale([]), 0);
  const samples = [{ t: 0, aFight: 500, bFight: 480, aMorale: 70, bMorale: 65 },
    { t: 120, aFight: 300, bFight: 400, aMorale: 40, bMorale: 55 }];
  const pts = observerGraphPoints(samples, 'aFight', 640, 100, 500);
  assert.equal(pts.length, 2);
  assert.ok(pts[0].y < pts[1].y, 'falling strength falls on graph');
  assert.ok(pts[1].x > pts[0].x && pts[1].x <= 640);
  assert.deepEqual(observerGraphPoints([], 'aFight', 640, 100, 500), []);
  assert.deepEqual(observerGraphPoints(samples, 'aFight', 640, 100, 0), []);
});

test('seed plumbing: explicit seed wins, nextSeed distinct + stable', () => {
  assert.equal(battleSeed('vaslui', 'a', 424242), 424242);
  assert.equal(battleSeed('vaslui', 'a'), battleSeed('vaslui', 'a'));
  assert.notEqual(nextSeed(424242), 424242);
  assert.equal(nextSeed(424242), nextSeed(424242));
  assert.notEqual(nextSeed(1), nextSeed(2));
});

let app;
before(async () => { app = await openApp(); });
after(closeApp);
const now = () => app.eval(() => { const { G, battle } = window.T; return { phase: G.phase, ai: G.aiVsAi,
  id: G.scenario.id, side: G.playerSide, difficulty: G.difficulty, seed: battle.getBattleSeed(), men: { ...G.initialMen } }; });
/** Click something that starts a battle and hold it at its first frames. */
const start = async sel => {
  await app.eval(() => { window.T.G.units = []; });
  await app.click(sel);
  await app.waitFor(() => window.T.G.units.length > 0 && window.T.G.phase !== 'menu');
  await app.eval(() => { window.T.G.simming = true; window.T.frame(); });
  return now();
};
const toMenu = () => app.eval(() => window.T.menu.backToMenu());

test('entry points: menu, briefing, test, siege, custom all watch', async () => {
  const seeds = new Set();
  const watch = async (sel, id) => { const b = await start(sel);
    assert.deepEqual([b.phase, b.ai, b.id, b.difficulty], ['battle', true, id, 'normal'], sel);
    assert.ok((await app.text('#toasts')).includes(`seed ${b.seed}`), `${sel}: the seed is shown`);
    seeds.add(b.seed); await toMenu(); return b; };
  await watch('#testWatchBtn', 'custom');
  await watch('#siegeWatchBtn', 'siege');
  const standard = await watch('#customWatchBtn', 'custom');
  await app.click('.sc-card[data-scenario="agincourt"]');
  await watch('#briefWatchBtn', 'agincourt');
  await app.click('#customBtn');
  await app.click('#optDiff [data-v="hard"]');
  const even = await watch('#customSetupWatchBtn', 'custom');
  assert.deepEqual(even.men, standard.men, 'Hard adds no enemy men to a watched battle');
  assert.equal(seeds.size, 5, 'every watch rolls a fresh seed');
  await app.eval(() => { window.T.G.difficulty = 'normal'; });
});

test('inspect any unit, no orders while watching', async () => {
  await app.battle('custom', 'ai');
  assert.equal(await app.eval(() => document.querySelectorAll('.unit-card').length - window.T.G.units.length), 0,
    'cards for both armies');
  assert.equal((await app.box('.tray-box')).shown, false, 'box select is an order tool');
  const orders = () => app.eval(() => window.T.G.units.map(u => [u.order, u.hasDest, u.formation, u.run, u.meleeMode, u.fireAtWill]));
  const was = await orders();
  for (const side of ['a', 'b']) {
    // the unit is where the player clicks: on the field, not on its card
    const at = await app.eval(s => { const { G, scene, hud } = window.T; hud.clearSelection();
      const u = G.units.find(x => x.side === s && x.def.formations.length > 1); G.cam.x = u.x; G.cam.z = u.z; G.cam.dist = 90;
      window.T.frame(); const i = G.units.filter(x => x.side === s).indexOf(u);
      const p = window.__game.unitScreenPos(i, s); return { x: p.x, y: p.y, id: u.id }; }, side);
    await app.clickAt(at.x, at.y);
    assert.deepEqual(await app.eval(() => window.T.G.selected.map(u => u.id)), [at.id], `click inspects side ${side}`);
    const panel = await app.eval(() => ({ select: !!document.querySelector('#selPanel #formSelect'),
      acts: [...document.querySelectorAll('#selPanel button[data-act]')].map(b => b.dataset.act).sort() }));
    assert.deepEqual(panel, { select: false, acts: ['deselect', 'expand', 'takecontrol'] },
      'take control is offered, orders are not');
    await app.clickAt(at.x + 200, at.y, { button: 'right' });
    assert.match(await app.text('#infoBar'), /no orders/i);
  }
  for (const k of ['r', 'm', 'h', 'v', 'g']) await app.key(k);
  assert.match(await app.text('#toasts'), /inspect only, no orders/);
  assert.deepEqual(await orders(), was, 'no click or key changed any unit');

  // playing: an enemy can be inspected, never ordered or taken over
  await app.battle('custom');
  const foe = await app.eval(() => { const { G, hud } = window.T, e = G.units.find(u => u.side === 'b');
    const run = e.run; hud.selectUnits([e]); hud.handleOrderButton('run');
    return { same: e.run === run, acts: [...document.querySelectorAll('#selPanel button[data-act]')].map(b => b.dataset.act).sort() }; });
  assert.deepEqual(foe, { same: true, acts: ['deselect', 'expand'] });
});

test('take control either side stops AI for that side', async () => {
  for (const [side, take] of [['a', '#obsTakeA'], ['b', '#obsTakeB'], ['b', '#selPanel [data-act="takecontrol"]']]) {
    await app.battle('custom', 'ai');
    if (take.startsWith('#obs')) await app.eval(() => window.T.menu.togglePause());
    else await app.eval(() => window.T.hud.selectUnits([window.T.G.units.find(u => u.side === 'b')]));
    await app.click(take);
    const after = await app.eval(() => { const { G } = window.T; return { ai: G.aiVsAi, side: G.playerSide, paused: G.paused,
      cards: [...document.querySelectorAll('.unit-card')].every(c =>
        G.units.find(u => u.id === +c.dataset.unitId).side === G.playerSide) }; });
    assert.deepEqual(after, { ai: false, side, paused: false, cards: true }, take);
    // your side waits for you, the other army is still commanded
    const moved = await app.eval(() => { const { G, hud } = window.T;
      hud.selectUnits(G.units.filter(u => u.side === G.playerSide)); hud.handleOrderButton('halt');
      const was = new Map(G.units.map(u => [u, [u.x, u.z]]));
      window.__game.simulate(12);
      window.T.G.simming = true;
      const far = mine => Math.max(...G.units.filter(u => (u.side === G.playerSide) === mine && !u.def.artillery)
        .map(u => Math.hypot(u.x - was.get(u)[0], u.z - was.get(u)[1])));
      return { mine: far(true), foe: far(false) }; });
    assert.ok(moved.mine < 3 && moved.foe > 8, `${take}: ${JSON.stringify(moved)}`);
    const id = await app.eval(() => { const { G, hud, input } = window.T, u = G.units.find(x => x.side === G.playerSide);
      hud.selectUnits([u]); input.issueOrderAt(u.x + 30, u.z); return [u.order, u.hasDest]; });
    assert.deepEqual(id, ['move', true], 'and obeys you');
  }
  // not a way to switch sides in your own battle, or after the end
  await app.battle('custom');
  assert.equal(await app.eval(() => window.T.battle.takeControl('b')), false);
  await app.battle('custom', 'ai');
  assert.equal(await app.eval(() => { window.__game.finishBattle('a'); return window.T.battle.takeControl('b'); }), false);
  await app.waitFor(() => document.getElementById('results').checkVisibility()); // opens 1.4s later
});

test('graphs + journal in pause and results, modal-stable', async () => {
  await app.battle('custom', 'ai', 99);
  const info = await app.eval(() => { window.__game.simulate(20); window.T.G.simming = true; return window.__game.observerState(); });
  assert.ok(info.samples >= 9 && info.samples <= 12, `fast-forward still samples every 2s (${info.samples} in 20s)`);
  assert.ok(info.lastSample.t >= 18 && info.lastSample.t <= 20, 'with true battle timestamps, not one lump at the end');
  const section = prefix => app.eval(p => {
    const cv = document.getElementById(p + 'Graph'), j = document.getElementById(p + 'Journal');
    const px = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data, seen = {};
    for (let i = 0; i < px.length; i += 4) { const k = px.slice(i, i + 3).join(); seen[k] = (seen[k] || 0) + 1; }
    const rgb = s => document.getElementById(p + 'Legend' + s).style.color.match(/\d+/g).join();
    const was = j.innerHTML; for (let i = 0; i < 60; i++) j.insertAdjacentHTML('beforeend', '<div class="obs-ev">x</div>');
    const st = getComputedStyle(j), out = { shown: document.getElementById(p + 'Box').checkVisibility(),
      a: seen[rgb('A')] || 0, b: seen[rgb('B')] || 0, seed: document.getElementById(p + 'Seed').textContent,
      wide: cv.getBoundingClientRect().width / cv.parentElement.getBoundingClientRect().width,
      long: [j.clientHeight, j.scrollHeight > j.clientHeight, st.overflowY, st.overscrollBehaviorY] };
    j.innerHTML = was; out.first = j.lastElementChild.textContent; return out;
  }, prefix);
  const check = (s, where) => {
    assert.ok(s.shown, where);
    assert.ok(s.a > 150 && s.b > 150, `${where}: both armies' lines are drawn (${s.a}, ${s.b} px)`);
    assert.match(s.seed, /^Seed 99 · Redcoats vs Bluecoats/);
    assert.ok(Math.abs(s.wide - 1) < 0.01, `${where}: graph spans the card`);
    assert.ok(s.long[0] <= 222 && s.long[1], `${where}: a long journal is capped at ${s.long[0]}px`);
    assert.deepEqual(s.long.slice(2), ['auto', 'contain'], 'and scrolls by itself');
    assert.equal(s.first, '0:00Watching AI vs AI (seed 99).', 'newest first, start last');
  };
  await app.eval(() => window.T.menu.togglePause()); check(await section('obs'), 'pause');
  await app.click('#resumeBtn');
  await app.eval(() => { window.__game.finishBattle('a', 'Test finish.'); });
  await app.waitFor(() => document.getElementById('results').checkVisibility());
  check(await section('resObs'), 'results');
  assert.match(await app.text('#resObsJournal'), /Test finish\./, 'the end is in the journal');

  await app.battle('custom'); await app.eval(() => window.T.menu.togglePause());
  assert.equal((await app.box('#obsBox')).shown, false, 'a battle you play has no observer box');
  await app.click('#resumeBtn');
});

test('rematch same/new seed + restart preserve seed', async () => {
  const hash = () => app.eval(() => { window.__game.simulate(6); window.T.G.simming = true; return window.__game.stateHash().hash; });
  await app.battle('custom', 'ai', 424242); const first = await hash();
  const pause = () => app.eval(() => window.T.menu.togglePause());
  await pause();
  assert.equal((await start('#obsRematchSameBtn')).seed, 424242);
  await app.battle('custom', 'ai', 424242); assert.equal(await hash(), first, 'and the same seed is the same battle');
  await pause();
  const next = await start('#obsRematchNewBtn');
  assert.deepEqual([next.seed, next.ai], [nextSeed(424242), true]);
  await pause();
  const again = await start('#restartBtn');
  assert.deepEqual([again.seed, again.ai, again.phase], [nextSeed(424242), true, 'battle'], 'watching restarts at once');
  for (const [btn, seed] of [['#resRematchSameBtn', 7], ['#resRematchNewBtn', nextSeed(7)]]) {
    await app.battle('custom', 'ai', 7);
    await app.eval(() => window.__game.finishBattle('a'));
    await app.waitFor(() => document.getElementById('results').checkVisibility());
    assert.equal((await start(btn)).seed, seed, btn);
  }
  // your own battle restarts from deployment, same seed
  await app.battle('custom', 'a', 31); await pause();
  const mine = await start('#restartBtn');
  assert.deepEqual([mine.seed, mine.ai, mine.phase], [31, false, 'deployment']);
  assert.deepEqual(app.errors, []);
});
